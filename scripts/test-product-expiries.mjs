import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { createClient } from '@supabase/supabase-js'
import { createHash, timingSafeEqual } from 'node:crypto'

const modules = { 'server-only': {} }
function load(path, imports = {}) {
  const source = fs.readFileSync(new URL('../' + path + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, name => {
    const value = imports[name] ?? modules[name]
    assert.ok(value, 'Unknown fixture ' + name)
    return value
  })
  modules['@/' + path] = modules['./' + path.split('/').pop()] = exports
  return exports
}
for (const name of ['authPolicy','companyTags','crm','quoteActions','quoteBuilder','maintenanceVisits','todayActions','warrantyImportHelpers']) {
  load('lib/' + name)
}
const { revenueFields, effectiveEndDate, billed, quoteProductFields } = load('lib/customerRevenue')
const { weeklyProductExpiries, weeklyInternalExpiries } = load('lib/productExpiries')
const { buildCustomerDigest } = load('lib/customerDigest')
const id = n => '00000000-0000-4000-8000-00000000000' + n
const [company, staff, user, oid, group, tenant] = [1,2,3,4,5,6].map(id)
const sample = { company_id: company, id: id(7), product_name: 'Support <West>', customer_name: 'A & B', expiry_date: '2026-12-27' }
const today = '2026-12-21'

test('exact end dates keep the final month inclusive and do not repeat one-off charges', () => {
  const form = new FormData()
  for (const [key, value] of Object.entries({ name: 'Service', quantity: 1, cost: '7', price: '10', first: '2026-01',
    cycle: 'monthly', billing: '12', end_date: '2026-12-03' })) form.set(key, value)
  const line = revenueFields(form)
  assert.equal(line.end_date, '2026-12-03')
  assert.equal(quoteProductFields(form).schedule.end_date, '2026-12-03')
  assert.equal(line.last_month, '2026-12-01')
  assert.equal(billed(line, '2026-12'), true)
  assert.equal(billed(line, '2027-01'), false)
  form.set('cycle','one-off')
  assert.equal(revenueFields(form).last_month, null)
  assert.equal(billed(revenueFields(form), '2026-12'), false)
  form.set('end_date', '2025-12-31')
  assert.equal(revenueFields(form), null)
  form.set('end_date','2026-02-29')
  assert.equal(revenueFields(form), null)
  assert.equal(quoteProductFields(form), null)
  assert.equal(effectiveEndDate({ last_month: '2028-02-01', end_date: null }), '2028-02-29')
  assert.equal(effectiveEndDate({ last_month: '2028-02-01', end_date: '2028-02-07' }), '2028-02-07')
  assert.equal(effectiveEndDate({ last_month: null, end_date: null }), '')
})

test('Today requires an administrator, limits results to visible companies and runs through Sunday inclusive', async () => {
  let calls = 0
  const client = fetch => createClient('https://fixture.invalid','test',{ global: { fetch }, auth: { persistSession: false } })
  const admin = client(async input => {
    calls++
    const url = new URL(input)
    assert.ok(url.pathname.endsWith('customer_product_expiries'))
    assert.deepEqual(url.searchParams.getAll('expiry_date'),['gte.' + today, 'lte.2026-12-27'])
    assert.equal(url.searchParams.get('select'), 'id,company_id,customer_name,product_name,expiry_date')
    return Response.json([sample, { ...sample, company_id: user }])
  })
  const internal = { id: id(8), company_id: user, name: 'Support', kind: 'Contract', expiry_date: today,
    companies: { company_name: 'Head office' } }
  let internalCalls = 0
  const account = { direct: null, supabase: client(async input => {
    const url = new URL(input)
    if (!url.pathname.endsWith('internal_company_items')) return Response.json([{ id: company }])
    internalCalls++
    assert.deepEqual(url.searchParams.getAll('expiry_date'),['gte.' + today, 'lte.2026-12-27'])
    assert.equal(url.searchParams.get('select'), 'id,company_id,kind,name,expiry_date,companies!inner(company_name)')
    return Response.json([internal])
  }) }
  const { todayProductExpiries } = load('app/customers/expiryActions', {
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => admin },
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
    '@/lib/warrantyImportHelpers': { warrantyToday: () => today },
  })
  assert.equal(await todayProductExpiries(), null)
  account.direct = { administrator: false }
  assert.equal(await todayProductExpiries(), null)
  assert.equal(calls,0)
  assert.equal(internalCalls,0)
  account.direct.administrator = true
  assert.deepEqual(await todayProductExpiries(), { rows: [sample], internal: [internal] })
  assert.equal(internalCalls,1)
  assert.equal((await weeklyProductExpiries(admin,today)).length,2)
})

test('on Sunday only same-day internal expiries are requested, including subsequent pages', async () => {
  const sunday = '2026-12-27'
  const client = createClient('https://fixture.invalid', 'test', { global: { fetch: async input => {
    const url = new URL(input)
    assert.deepEqual(url.searchParams.getAll('expiry_date'), ['gte.' + sunday, 'lte.' + sunday])
    assert.equal(url.searchParams.get('order'), 'expiry_date.asc,id.asc')
    return Response.json(Array(url.searchParams.get('offset') === '0' ? 100 : 1).fill({ expiry_date: sunday }))
  } } })
  assert.equal((await weeklyInternalExpiries(client, sunday)).length, 101)
})

test('shared digest excludes internal companies and indirect task links before building actions', async () => {
  const hidden = { id: user, company_name: 'Private', tags: ['#Internal-Company'] }
  const visible = { id: company, company_name: 'Public', tags: ['#internal-it'] }
  const linked = { id: id(7), companies: hidden }
  const rows = {
    companies: [hidden, visible], contacts: [linked], quotes: [linked], deals: [linked],
    crm_tasks: [linked, { deals: linked }, { contacts: linked }, { title: 'Unassigned' }],
  }
  const client = createClient('https://fixture.invalid', 'test', { global: { fetch: async input => {
    const url = new URL(input)
    assert.match(url.searchParams.get('select'), /tags/)
    return Response.json(rows[url.pathname.split('/').pop()])
  } } })
  const result = await modules['./todayActions'].loadTodayQueue(client, 'shared-digest')
  assert.deepEqual(result, { companies: [visible], contacts: [], quotes: [], deals: [],
    tasks: [{ title: 'Unassigned' }], error: null })
})

test('No further contact retains legacy filters and accepts imported labels', () => {
  const { cleanOutcome, outcomeLabel } = load('lib/relationship')
  for (const value of ['Negative', 'negative', 'No further contact', 'no_further_contact']) {
    assert.equal(cleanOutcome(value), 'negative')
    assert.equal(outcomeLabel(value), 'No further contact')
  }
  assert.equal(outcomeLabel('No answer'), 'No answer')
})

test('only the weekly admin digest has product reminders, escaped labels and dates from today through Sunday', () => {
  const rows = [sample, { ...sample, expiry_date: today, product_name: 'Today only' },
    { ...sample, expiry_date: '2026-12-20', product_name: 'Old product' },
    { ...sample, expiry_date: '2026-12-28', product_name: 'Next week product' }]
  const digest = (cadence, extra) => buildCustomerDigest({
    warranties: [], visits: [], quotes: [], todayActions: [],
  }, today, '2027-01-20', cadence, new URL('https://example.test'), false, extra).html
  const admin = digest('weekly', rows)
  assert.match(admin, /Support &lt;West&gt;/)
  assert.match(admin, /A &amp; B/)
  assert.match(admin, /27 Dec 2026/)
  assert.match(admin, /Today only/)
  assert.ok(admin.includes('/companies/' + company + '?item=' + sample.id + '#revenue'))
  assert.doesNotMatch(admin, /Old product|Next week product/)
  for (const html of [digest('daily', rows), digest('weekly')]) {
    assert.doesNotMatch(html,/Products and subscriptions|Support|Today only/)
    assert.match(html, /Expiring warranties/)
  }
})

test('scheduled reminders require direct Entra membership, a fixed mapping and a verified active account', async t => {
  t.mock.method(global, 'fetch', async input => {
    const url = new URL(input)
    assert.equal(url.origin, 'https://graph.microsoft.com')
    assert.equal(url.pathname, '/v1.0/groups/' + group + '/members')
    if (url.searchParams.has('page')) return Response.json({ value: [{ id: oid }] })
    return Response.json({ value: [{ id: id(9) }], '@odata.nextLink': url.origin + url.pathname + '?page=2' })
  })
  const config = { groups: { administrators: group }, tenantId: tenant, masterUserId: id(8) }
  process.env.ENTRA_ACCOUNT_MAP = JSON.stringify({ [oid]: staff, [id(7)]: user })
  process.env.M365_TENANT_ID = tenant
  const { expiryRecipients, weeklyAdminIds } = load('lib/digestAdmins', {
    './authConfig': { getAuthConfig: () => config, microsoftAvailable: () => true },
    './m365Graph': { getGraphAccessToken: async () => 'test-only' },
    './userSettingsServer': { verifiedDigestEmail: u => u.verified ? u.email : null },
  })
  const record = { id: staff, email: 'admin@example.test', verified: true, role: 'authenticated' }
  const client = { auth: { admin: { getUserById: async value => {
    assert.equal(value, staff)
    return { data: { user: record } }
  } } } }
  assert.deepEqual([...(await expiryRecipients(client))], [record.email])
  record.verified = false
  assert.equal((await expiryRecipients(client)).size,0)
  global.fetch = async () => new Response(null,{ status: 403 })
  assert.equal(await weeklyAdminIds(),null)
  global.fetch = async () => Response.json({value: [{id:oid}], '@odata.nextLink': 'https://example.invalid/members'})
  assert.equal(await weeklyAdminIds(),null)
  process.env.M365_TENANT_ID = id(9)
  assert.equal(await weeklyAdminIds(),null)
})

test('scheduled batches isolate the expiry section by cadence and verified administrator', async () => {
  const sent = []
  const people = [{ id: staff, email: 'admin@example.test' }, { id: user, email: 'staff@example.test' }]
  const client = {
    from: () => ({
      select() { return this }, order() { return this }, limit() { return { data: people.map(p => ({ user_id: p.id })) } },
    }),
    auth: { admin: { getUserById: async id => ({ data: { user: people.find(p => p.id === id) } }) } },
  }
  const route = load('app/api/customer-digest/[slot]/route', {
    'node:crypto': { createHash, timingSafeEqual },
    '@/lib/customerDigestServer': {
      loadDigestItems: async () => ({ items: { warranties: [], visits: [] } }),
      sendClaimedDigest: async (_, payload) => { sent.push(payload); return 'accepted' },
    },
    '@/lib/userSettings': { readDigestTimes: () => ({}), isDigestTimesSchemaMissing: () => false },
    '@/lib/userSettingsServer': { verifiedDigestEmail: u => u.email, legacyDigestEmail: () => null },
    '@/lib/digestSchedule': {
      digestScheduleWindows: () => [{ date: today }], dueDigestCadences: () => ['daily', 'weekly'],
    },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => client },
    '@/lib/m365Graph': { getM365ConfigStatus: () => ({ ready: true }) },
    '@/lib/digestAdmins': { expiryRecipients: async () => new Set([people[0].email]) },
    '@/lib/productExpiries': { weeklyProductExpiries: async () => [sample] },
  })
  process.env.CRON_SECRET = 'fixture'
  const result = await route.GET(new Request('https://example.test', { headers: { authorization: 'Bearer fixture' } }),
    { params: Promise.resolve({ slot: 'check' }) })
  assert.equal(result.status, 200)
  assert.equal(sent.length, 4)
  assert.equal(sent.filter(entry => entry.adminExpiries).length, 1)
  for (const entry of sent) {
    assert.deepEqual(entry.adminExpiries, entry.cadence === 'weekly' && entry.address === people[0].email ? [sample] : undefined)
    assert.ok(!JSON.stringify(entry.items).includes(sample.product_name))
  }
})
