import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const modules = { 'server-only': {}, 'next/cache': { revalidatePath() {} } }
function load(path) {
  const source = fs.readFileSync(new URL('../' + path + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, id => {
    assert.ok(modules[id], 'Missing fixture for ' + id)
    return modules[id]
  })
  modules['@/' + path] = modules['./' + path.split('/').pop()] = exports
  return exports
}

for (const name of ['authPolicy', 'companyTags', 'crm', 'marketingImportHelpers', 'onboarding']) load('lib/' + name)
const { validMailbox, validTarget, deliveryState } = modules['./onboarding']
const company = 'abcde000-0000-4000-8000-000000000001'
const contact = 'abcde000-0000-4000-8000-000000000002'
const recipient = 'person@example.test'
const engineer = 'team@example.test'
const today = '2026-01-01'
Object.assign(process.env, {
  NEXT_PUBLIC_APP_URL: 'https://compass.example.test',
  ONBOARDING_ENGINEERS: ' Team@example.test, bad, team@example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test',
})

function fixture() {
  const row = {
    id: company, company_name: 'A < B', dnc: false,
    contacts: [{ id: contact, first_name: 'Al & Co', email: recipient, is_active: true, dnc: false }],
  }
  const sent = []
  let plan
  const db = {
    from(table) {
      const filters = {}
      let patch, insert
      return {
        select() { return this },
        or() { return this },
        eq(key, value) { filters[key] = value; return this },
        is(key, value) { return this.eq(key, value) },
        insert(value) { insert = value; return this },
        update(value) { patch = value; return this },
        single() {
          if (plan) return { error: { code: '23505' } }
          plan = { ...insert, completed: [], welcome_status: 'pending', checklist_status: 'pending',
            welcome_attempted_at: null, checklist_attempted_at: null }
          return { data: { ...plan } }
        },
        delete() { this.removing = true; return this },
        maybeSingle() {
          if (insert) return this.single()
          const record = table === 'companies' ? row : table === 'quotes' ? mock.quote : plan
          if (!record || Object.keys(filters).some(key => record[key] !== filters[key])) return { data: null }
          if (patch) Object.assign(record, patch)
          if (this.removing) plan = undefined
          return { data: { ...record } }
        },
      }
    },
  }
  const account = { supabase: db }
  const mock = { plan: () => plan, row, sent, account, fail: '' }
  modules['@/lib/userSettingsServer'] = { getSettingsAccount: async () => mock.account }
  modules['@/lib/warrantyImportHelpers'] = { warrantyToday: () => today }
  modules['./supabaseAdmin'] = { createSupabaseAdminClient: () => db }
  modules['./m365Graph'] = {
    getM365ConfigStatus: () => ({ ready: true }),
    async sendM365Mail(mail) {
      sent.push(mail)
      if (mail.to === mock.fail) throw Error('test transport failure')
      return { accepted: true }
    },
  }
  const server = load('lib/onboardingServer')
  const actions = load('app/onboarding/actions')
  const form = new FormData()
  for (const [key, value] of Object.entries({
    company, contact, email: recipient, engineer, target: today, message: 'Welcome <b>aboard</b>', job: 'Internal <job>',
  })) form.set(key, value)
  return Object.assign(mock, { form, server, ...actions })
}

test('only live Compass defaults to the approved inbox and explicit lists take precedence', async t => {
  const { server, sent } = fixture()
  const saved = { ...process.env }
  t.after(() => {
    for (const key of ['ONBOARDING_ENGINEERS', 'NEXT_PUBLIC_APP_URL', 'VERCEL_ENV']) {
      if (key in saved) process.env[key] = saved[key]
      else delete process.env[key]
    }
  })
  delete process.env.ONBOARDING_ENGINEERS
  process.env.VERCEL_ENV = 'production'
  assert.deepEqual(server.mailSetup().engineers, [])
  process.env.NEXT_PUBLIC_APP_URL = 'https://compass.fixingit.tech/'
  assert.deepEqual(server.mailSetup().engineers, ['help@fixingit.tech'])
  process.env.ONBOARDING_ENGINEERS = engineer
  assert.deepEqual(server.mailSetup().engineers, [engineer])
  process.env.ONBOARDING_ENGINEERS = ''
  assert.ok(server.mailSetup().missing.includes('ONBOARDING_ENGINEERS'))
  delete process.env.ONBOARDING_ENGINEERS
  process.env.VERCEL_ENV = 'preview'
  assert.deepEqual(server.mailSetup().engineers, [])
  assert.equal(sent.length, 0)
})

test('company profiles hide onboarding for manual completion and fully completed checklists', () => {
  const { onboardingComplete } = modules['./onboarding']
  assert.equal(onboardingComplete(null), false)
  assert.equal(onboardingComplete({ existing_customer: true, jobs: null, completed: [] }), true)
  const plan = { existing_customer: false, jobs: ['Plan', 'Handover'], completed: [] }
  assert.equal(onboardingComplete(plan), false)
  assert.equal(onboardingComplete({ ...plan, completed: [1] }), false)
  assert.equal(onboardingComplete({ ...plan, completed: [0, 1] }), true)
})

test('reviewing a won quote is read-only until the right customer is confirmed', async () => {
  const f = fixture()
  Object.assign(f.row, { relationship_status: 'lead', updated_at: 'stamp' })
  f.quote = { id: contact, company_id: company, status: 'issued' }
  assert.ok((await f.reviewWonQuote(contact)).error)
  f.quote.status = 'won'
  assert.equal((await f.reviewWonQuote(contact)).needsCustomer, true)
  assert.ok((await f.reviewWonQuote(contact, contact)).error)
  assert.equal(f.row.relationship_status, 'lead')
  assert.equal((await f.reviewWonQuote(contact, company)).needsCustomer, false)
  assert.equal(f.row.relationship_status, 'customer')
  assert.equal(f.plan(), undefined)
  assert.equal(f.sent.length, 0)
})

test('existing customers can be marked complete and restored without mail or a contact', async () => {
  const f = fixture()
  f.quote = { id: contact, company_id: company, status: 'won' }
  f.row.dnc = true
  assert.equal(await f.setExistingCustomerComplete(company, true), '')
  assert.equal((await f.reviewWonQuote(contact)).status, 'complete')
  assert.ok(await f.sendOutstanding(company, 'welcome', null))
  assert.ok(await f.sendOutstanding(company, 'checklist', null))
  assert.equal(await f.setExistingCustomerComplete(company, false), '')
  assert.equal(f.plan(), undefined)
  f.account = null
  assert.match(await f.setExistingCustomerComplete(company, true), /session/)
  assert.equal(f.sent.length, 0)
})

test('start saves once and sends two distinct, escaped messages with a staff-only link', async () => {
  const f = fixture()
  assert.deepEqual(f.server.mailSetup().engineers, [engineer])
  assert.equal(await f.startOnboarding(f.form), '')
  assert.match(await f.startOnboarding(f.form), /already exists/)
  assert.ok(await f.setExistingCustomerComplete(company, true))
  assert.ok(await f.setExistingCustomerComplete(company, false))
  assert.deepEqual(f.sent.map(mail => mail.to), [recipient, engineer])
  assert.match(f.sent[0].html, /Hi Al &amp; Co/)
  assert.match(f.sent[0].html, /Welcome &lt;b&gt;aboard/)
  assert.doesNotMatch(f.sent[0].html, /Internal|team@|compass.example/)
  assert.match(f.sent[1].html, /Internal &lt;job&gt;/)
  assert.ok(f.sent[1].html.includes('https://compass.example.test/onboarding?company=' + company))
  assert.equal(f.plan().welcome_status, 'accepted')
  assert.equal(f.plan().checklist_status, 'accepted')
})

test('rejects a stale address, unauthorised engineer, invalid jobs, dates and contacts before saving', async () => {
  const f = fixture()
  for (const [key, value] of Object.entries({
    email: 'changed@example.test', engineer: 'other@example.test', job: '  ', contact: company,
    company: contact, target: '2026-02-30', message: '',
  })) {
    const original = f.form.get(key)
    f.form.set(key, value)
    assert.ok(await f.startOnboarding(f.form))
    f.form.set(key, original)
  }
  f.row.dnc = true
  assert.ok(await f.startOnboarding(f.form))
  f.row.dnc = false
  f.row.contacts[0].dnc = true
  assert.ok(await f.startOnboarding(f.form))
  f.row.contacts[0].dnc = false
  f.row.contacts[0].is_active = false
  assert.ok(await f.startOnboarding(f.form))
  f.account = null
  assert.match(await f.startOnboarding(f.form), /session/)
  assert.match(await f.setJob(company, 0, true), /session/)
  assert.match(await f.sendOutstanding(company, 'welcome', null), /session/)
  assert.equal(f.plan(), undefined)
  assert.equal(f.sent.length, 0)
  assert.equal(validTarget('2025-12-31', today), false)
  assert.equal(validMailbox('person@example.test,other@example.test'), false)
})

test('unconfirmed welcome leaves checklist available and retries recheck the CRM contact and claim once', async () => {
  const f = fixture()
  f.fail = recipient
  await f.startOnboarding(f.form)
  const snapshot = { ...f.plan() }
  assert.equal(snapshot.welcome_status, 'failed')
  assert.equal(snapshot.checklist_status, 'accepted')
  const retry = () => f.sendOutstanding(company, 'welcome', snapshot.welcome_attempted_at)
  f.row.dnc = true
  assert.match(await retry(), /contact permissions/)
  f.row.dnc = false
  f.fail = ''
  await Promise.all([retry(), retry()])
  await f.server.deliver(snapshot, 'A', 'welcome')
  await f.sendOutstanding(company, 'checklist', snapshot.checklist_attempted_at)
  assert.deepEqual(f.sent.map(mail => mail.to), [recipient, engineer, recipient])
  assert.equal(f.plan().welcome_status, 'accepted')
})

test('a second email failure never resends the customer welcome and interrupted attempts are held for review', async () => {
  const f = fixture()
  f.fail = engineer
  await f.startOnboarding(f.form)
  assert.equal(f.plan().checklist_status, 'failed')
  const stamp = f.plan().checklist_attempted_at
  f.plan().checklist_status = 'sending'
  await f.sendOutstanding(company, 'checklist', stamp)
  assert.equal(deliveryState(f.plan(), 'checklist', Date.parse(stamp) + 120000), 'failed')
  f.plan().checklist_attempted_at = new Date(Date.now() - 125000).toISOString()
  f.fail = ''
  await f.sendOutstanding(company, 'checklist', f.plan().checklist_attempted_at)
  assert.deepEqual(f.sent.map(mail => mail.to), [recipient, engineer, engineer])
})
