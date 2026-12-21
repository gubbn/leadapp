import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
function load(file, modules = {}) {
  const source = fs.readFileSync(new URL('../' + file + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, id => modules[id] ?? require(id))
  return exports
}
const maths = load('lib/customerRevenue')
const id = n => '00000000-0000-4000-8000-00000000000' + n
const company = id(1), alex = id(2), sam = id(3)
function form(values = {}) {
  const data = new FormData()
  for (const [k, v] of Object.entries({ name: 'Support', quantity: '2', cost: '10.25', price: '25',
    first: '2026-05', cycle: 'monthly', ...values })) data.set(k, v)
  return data
}

test('monthly billing includes the end month, renewals are annual and one-off costs never recur', () => {
  const monthly = maths.revenueFields(form({ last: '2026-06' }))
  const renewal = maths.revenueFields(form({ cycle: 'annual', quantity: '1', cost: '50', price: '100' }))
  const equipment = maths.revenueFields(form({ cycle: 'one-off', quantity: '1', cost: '70', price: '50' }))
  const lines = [monthly, renewal, equipment]
  assert.deepEqual(maths.revenueTotals(lines, '2026-05'), { charge: 20000, cost: 14050, profit: 5950, margin: '29.8%' })
  assert.equal(maths.revenueTotals(lines, '2026-04').margin, '—')
  assert.equal(maths.revenueTotals(lines, '2026-06').charge, 5000)
  assert.equal(maths.revenueTotals(lines, '2026-07').charge, 0)
  assert.equal(maths.revenueTotals(lines, '2027-05').charge, 10000)
  assert.equal(maths.revenueTotals([equipment], '2026-05').margin, '-40.0%')
  assert.deepEqual(maths.profitability(500,0), { charge: 0, cost: 500, profit: -500, margin: '—' })
})
test('invalid prices, dates and fractional quantities cannot be saved', () => {
  for (const values of [{ quantity: '0' }, { quantity: '1.5' }, { first: '2026-13' }, { last: '2026-04' },
    { price: '1.234' }, { price: '' }, { cost: '-2' }, { cycle: 'quarterly' }]) {
    assert.equal(maths.revenueFields(form(values)), null)
  }
})
function fixture() {
  const contacts = [
    { id: alex, company_id: company, email: 'alex@example.test' },
    { id: sam, company_id: company, email: 'sam@example.test' },
  ]
  let adminCalls = 0
  const requests = []
  const prefs = contacts.map(c => ({ ...c, contact_id: c.id, opted_out: false, contactable: true }))
  const client = { from: table => {
    const matches = table === 'contacts' ? contacts : []
    return {
      select() { return this }, or() { return this }, eq() { return this }, order() { return this },
      async in() { return { data: matches } }, async range() { return { data: [] } },
      async maybeSingle() { return { data: matches[0] } },
    }
  } }
  const account = { direct: null, user: { id: id(4) }, supabase: client }
  const admin = {
    from(table) {
      assert.equal(table, 'campaign_recipient_preferences')
      return { select() { return this }, in() { return this }, async returns() { return { data: prefs } } }
    },
    async rpc(name, args) {
      assert.equal(name, 'record_campaign_opt_out')
      requests.push(args)
      prefs.find(p => p.contact_id === args.p_contact).opted_out = true
      return { data: true }
    },
  }
  const modules = {
    '@/lib/customerRevenue': maths, '@/lib/companyTags': { customerCompanyFilter: 'customer' },
    '@/lib/authPolicy': load('lib/authPolicy'), '@/lib/marketingImportHelpers': { isValidEmail: value => value.includes('@') },
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account.user ? account : null },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => { adminCalls++; return admin } },
  }
  const prefsApi = load('app/campaigns/preferences', modules)
  return { account, requests, prefs, adminCalls: () => adminCalls, ...prefsApi,
    ...load('app/campaigns/screen', { './preferences': prefsApi }), ...load('app/customers/revenueActions', modules) }
}
test('financial actions require a Microsoft admin and a visible customer', async () => {
  const f = fixture()
  for (const direct of [null, { administrator: false }]) {
    f.account.direct = direct
    assert.equal(await f.customerRevenue(), null)
    assert.match(await f.changeRevenue(company, form()), /Administrator/)
    assert.match(await f.changeRevenue(company, form(), id(5), id(6), true), /Administrator/)
  }
  assert.equal(f.adminCalls(), 0)
  f.account.direct = { administrator: true }
  assert.deepEqual(await f.customerRevenue(), { lines: [] })
  assert.match(await f.changeRevenue(company, form()), /no longer available/)
})
test('staff can opt out the sender alone and stale exports are rechecked', async () => {
  const f = fixture()
  const rows = f.prefs.map(p => ({ ...p }))
  assert.equal((await f.eligibleRows(rows)).length, 2)
  assert.ok(await f.recordStaffOptOut(alex, 'different@example.test'))
  assert.equal(f.requests.length, 0)
  assert.equal(await f.recordStaffOptOut(alex, 'ALEX@example.test'), '')
  assert.equal(f.requests[0].p_actor, f.account.user.id)
  assert.deepEqual((await f.eligibleRows(rows)).map(r => r.contact_id), [sam])
  assert.equal((await f.eligibleRows([{ ...rows[1], email: 'old@example.test' }])).length, 0)
  f.prefs[1].contactable = false
  assert.equal((await f.eligibleRows(rows)).length, 0)
  f.account.user = null
  assert.ok(await f.recordStaffOptOut(alex, 'alex@example.test'))
  await assert.rejects(f.eligibleRows(rows))
})
