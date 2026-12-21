import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { createRequire } from 'node:module'
import { createClient } from '@supabase/supabase-js'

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
const maths = load('lib/customerRevenue', { './quoteBuilder': load('lib/quoteBuilder') })
const choices = load('lib/productChoices')
const revenueModules = {
  '@/lib/customerRevenue': maths, '@/lib/companyTags': { customerCompanyFilter: 'customer' },
  '@/lib/warrantyImportHelpers': { warrantyToday: () => '2026-12-21' },
  'next/cache': { revalidatePath: () => {} },
}
const id = n => '00000000-0000-4000-8000-00000000000' + n
const company = id(1), alex = id(2), sam = id(3)
function form(values = {}) {
  const data = new FormData()
  for (const [k, v] of Object.entries({ name: 'Support', quantity: '2', cost: '10.25', price: '25',
    first: '2026-05', cycle: 'monthly', ...values })) data.set(k, v)
  return data
}

test('product search combines quote numbers, status and product names, and fresh terms follow the new start month', () => {
  const source = { id: id(6), quote_number: 'Cust003', issued_on: '2024-01-09', status: 'won', company_id: company }
  const item = { id: id(7), name: 'Managed IT Support', cost_pence: 812.3456, price_pence: 1000.5, term: 12,
    cycle: 'monthly', first_month: null, quantity: 3, last_month: '2024-12-01', end_date: '2024-12-31' }
  const copy = choices.productFromQuote(item, source)
  assert.deepEqual(copy, { id: id(7), name: item.name, quantity: 3, cost: 8.123456, sell: 10.005, billing: '12',
    quote: { id: id(6), quote_number: 'Cust003', issued_on: '2024-01-09', status: 'won' } })
  assert.equal(choices.matchesProductSearch('  SUPPORT  cust003 WoN ', copy.name, copy.quote), true)
  assert.equal(choices.matchesProductSearch('cust004', copy.name, copy.quote), false)
  assert.equal(choices.matchesProductSearch('cust003', '', copy.quote), true)
  assert.equal(choices.productFromQuote({ ...item, first_month: '2024-01-01' }, source).billing, 'monthly')
  assert.equal(choices.productFromQuote({ ...item, cycle: 'annual' }, source).billing, 'annual')
  assert.equal(choices.termEnd('2027-03', 12), '2028-02-29')
  assert.equal(choices.termEnd('2026-12', 36), '2029-11-30')
  assert.equal(choices.termEnd('2026-12', 1), '')
  const line = maths.revenueFields(form({ cost: String(copy.cost), price: String(copy.sell), quantity: copy.quantity }))
  assert.deepEqual(maths.revenueAmounts(line), { cost: 2437, charge: 3002 })
  assert.equal(maths.revenueFields(form({ cost: '' })).cost_pence, null)
  assert.equal(maths.revenueFields(form({ cost: '0', price: '-0.005' })).price_pence, -0.5)
})

test('admin product sources exclude other customers, the current quote, deleted products and private supplier fields', async () => {
  const client = fetch => createClient('https://fixture.invalid', 'test', { global: { fetch }, auth: { persistSession: false } })
  const source = { id: id(6), company_id: company, quote_number: 'Cust003', status: 'issued', issued_on: '2026-04-01' }
  const item = { name: 'Licence', cost_pence: 101, price_pence: 412, term: 24, quantity: 30, cycle: 'monthly', first_month: null }
  let calls = 0
  const publicDb = client(async input => {
    const url = new URL(input)
    calls++
    assert.ok(url.pathname.endsWith('/quotes'))
    assert.match(url.searchParams.get('select'), /companies!inner/)
    assert.equal(url.searchParams.get('company_id'), 'eq.' + company)
    assert.equal(url.searchParams.get('id'), 'neq.' + id(5))
    return Response.json([source, { ...source, id: id(5) }, { ...source, company_id: sam, id: id(8) },
      { ...source, id: id(4), quote_number: 'Cust002', companies: { id: company } }])
  })
  const admin = client(async input => {
    const url = new URL(input)
    calls++
    assert.ok(url.pathname.endsWith('/quote_revenue_items'))
    assert.equal(url.searchParams.get('quote_id'), 'in.(' + source.id + ',' + id(4) + ')')
    return Response.json([source.id, id(5), id(8)].map((quote_id, index) => ({ ...item, quote_id, id: id(7 + index) })))
  })
  const account = { supabase: publicDb, direct: null }
  const api = load('app/components/productSources', {
    '@/lib/quoteCatalogue': { readCatalogue: async () => {
      calls++
      return { products: [
        { id: 'deleted', name: 'Removed', deleted: true },
        { id: 'live', name: 'Current product', term: 12, cost: 0, sell: 22.123456, agent: true, paxId: 'private' },
        { id: 'manual', name: 'Manual item', term: 1, cost: null, sell: null, agent: false, review: 'private' },
      ] }
    } },
    '@/lib/productChoices': choices, '@/lib/authPolicy': load('lib/authPolicy'),
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => admin },
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
  })
  for (const direct of [null, { administrator: false }]) {
    account.direct = direct
    assert.equal(await api.quotePriceList(), null)
    assert.equal(await api.previousQuoteProducts(company, id(5)), null)
  }
  account.direct = { administrator: true }
  assert.equal(await api.previousQuoteProducts('invalid', id(5)), null)
  assert.equal(calls, 0)
  assert.deepEqual(await api.quotePriceList(), [
    { id: 'live', name: 'Current product', billing: '12', cost: 0, sell: 22.123456, quantity: 1, review: false },
    { id: 'manual', name: 'Manual item', billing: 'one-off', cost: null, sell: null, quantity: 1, review: true },
  ])
  const { products: previous, withoutItems } = await api.previousQuoteProducts(company, id(5))
  assert.deepEqual(withoutItems, [{ id: id(4), quote_number: 'Cust002', status: 'issued', issued_on: '2026-04-01' }])
  assert.equal(previous.length, 1)
  assert.equal(previous[0].quote.id, source.id)
  assert.equal(previous[0].quantity, 30)
  assert.equal(previous[0].cost, 1.01)
  assert.equal(calls, 3)
})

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
    { price: '1.2345678' }, { price: '' }, { cost: '-2' }, { cycle: 'quarterly' }]) {
    assert.equal(maths.revenueFields(form(values)), null)
  }
})

test('existing quote items support one-off, annual, ongoing and fixed monthly billing with exact unit prices', () => {
  for (const [billing, cycle, term] of [['one-off','one-off',1], ['annual','annual',1], ['monthly','monthly',1],
    ['12','monthly',12], ['24','monthly',24], ['36','monthly',36]]) {
    const fields = maths.quoteProductFields(form({ billing, price: '10.005', cost: '8.123456' }))
    assert.deepEqual(fields.schedule, { cycle, term, end_date: null })
    assert.deepEqual(fields.values, { name: 'Support', quantity: 2, price_pence: 1000.5, cost_pence: 812.3456 })
  }
  const unknown = maths.quoteProductFields(form({ billing: 'one-off', cost: '' }))
  assert.equal(unknown.values.cost_pence, null)
  assert.equal(maths.quoteProductFields(form({ billing: 'one-off', cost: '0' })).values.cost_pence, 0)
  for (const values of [{ name: ' ' }, { quantity: '0' }, { quantity: '1.5' }, { billing: 'invalid' },
    { price: '' }, { price: '1.1234567' }, { cost: '-1' }, { price: '10000001' }]) {
    assert.equal(maths.quoteProductFields(form({ billing: 'monthly', ...values })), null)
  }
})

test('editing an existing quote requires a visible company, current status, admin access and a matching line revision', async () => {
  const quote = { id: id(5), company_id: company, status: 'issued' }
  let stored = null
  let privateRequests = 0
  // Use the real query builder with a local transport to verify PostgREST filters and payloads.
  const client = fetch => createClient('https://fixture.invalid', 'fixture', {
    global: { fetch }, auth: { persistSession: false, autoRefreshToken: false },
  })
  const publicDb = client(async url => {
    const { pathname, searchParams: params } = new URL(url)
    assert.ok(pathname.endsWith('/quotes'))
    assert.match(params.get('select'), /companies!inner/)
    const visible = Object.entries(quote).every(([key, value]) => params.get(key) === 'eq.' + value)
    return Response.json(visible ? [quote] : [])
  })
  const privateDb = client(async (url, opts) => {
    privateRequests++
    const { pathname, searchParams: params } = new URL(url)
    assert.ok(pathname.endsWith('/quote_revenue_items'))
    const body = opts.body ? JSON.parse(opts.body) : null
    if (opts.method === 'POST') {
      assert.equal(body.quote_id, quote.id)
      assert.equal(body.updated_by, alex)
      if (stored) return Response.json({ code: '23505' }, { status: 409 })
      stored = { ...body, id: id(6), first_month: null, last_month: null }
    } else {
      assert.equal(params.get('quote_id'), 'eq.' + quote.id)
      if (opts.method === 'GET') return Response.json(stored ? [stored] : [])
      if (params.get('id') !== 'eq.' + stored.id || params.get('revision') !== 'eq.' + stored.revision) {
        return Response.json([], { status: 200 })
      }
      if (opts.method === 'DELETE') {
        const deleted = stored
        stored = null
        return Response.json([deleted])
      }
      assert.equal(params.get('first_month'), stored.first_month ? 'not.is.null' : 'is.null')
      assert.ok(!('first_month' in body || 'quote_id' in body))
      Object.assign(stored, body)
    }
    return Response.json([stored])
  })
  const account = { direct: null, user: { id: alex }, supabase: publicDb }
  const api = load('app/quotes/[id]/productActions', {
    ...revenueModules, '@/lib/authPolicy': load('lib/authPolicy'),
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => privateDb },
  })
  const add = { action: 'add', line: 1 }
  const input = form({ billing: '24', updated_by: sam, first: '2027-04' })
  for (const direct of [null, { administrator: false }]) {
    account.direct = direct
    assert.ok((await api.quoteProducts(quote)).error)
    assert.ok((await api.changeQuoteProduct(quote, add, input)).error)
  }
  account.direct = { administrator: true }
  for (const change of [{ company_id: sam }, { status: 'won' }, { id: id(8) }]) {
    assert.ok((await api.changeQuoteProduct({ ...quote, ...change }, add, input)).error)
  }
  assert.ok((await api.changeQuoteProduct(quote, add, form({ billing: 'custom' }))).error)
  assert.equal(privateRequests, 0)
  const { product } = await api.changeQuoteProduct(quote, add, input)
  assert.equal(product.term, 24)
  assert.equal(product.first_month, null)
  assert.ok((await api.changeQuoteProduct(quote, add, input)).error)
  assert.deepEqual((await api.quoteProducts(quote)).products, [product])
  const edit = { action: 'edit', id: product.id, revision: product.revision }
  assert.ok((await api.changeQuoteProduct(quote, { ...edit, revision: sam }, input)).error)
  quote.status = 'won'
  const updated = await api.changeQuoteProduct(quote, edit, form({ billing: '12', price: '20.05' }))
  assert.equal(updated.product.price_pence, 2005)
  assert.equal(updated.product.term, 12)
  stored.first_month = '2027-01-01'
  stored.last_month = '2027-12-01'
  const custom = await api.changeQuoteProduct(quote, { ...edit, revision: stored.revision }, form({ billing: 'custom', price: '21' }))
  assert.equal(custom.product.last_month, '2027-12-01')
  assert.equal(custom.product.term, 12)
  assert.equal(custom.product.price_pence, 2100)
  const dated = await api.changeQuoteProduct(quote, { ...edit, revision: stored.revision },
    form({ billing: 'custom', price: '21', end_date: '2027-05-12' }))
  assert.equal(dated.product.end_date, '2027-05-12')
  assert.equal(dated.product.first_month, '2027-01-01')
  assert.equal(dated.product.last_month, '2027-05-01')
  assert.ok((await api.changeQuoteProduct(quote, { ...edit, action: 'remove' }, input)).error)
  assert.deepEqual(await api.changeQuoteProduct(quote, { ...edit, revision: stored.revision, action: 'remove' }, input), { product: null })
  assert.equal(stored, null)
})
test('won items retain sub-penny prices, signed discounts and unknown costs without overstating profit', () => {
  const item = maths.revenueFields(form({ price: '10.005', cost: '9.016', quantity: '3', last: '2027-04' }))
  const credit = maths.revenueFields(form({ price: '-0.005', cost: '0', quantity: '1', cycle: 'one-off' }))
  assert.deepEqual(maths.revenueTotals([item, credit], '2026-05'), { charge: 3001, cost: 2705, profit: 296, margin: '9.9%' })
  assert.equal(maths.revenueTotals([item, credit], '2027-04').charge, 3002)
  assert.equal(maths.revenueTotals([item], '2027-05').charge, 0)
  assert.deepEqual(maths.revenueTotals([item, { ...credit, cost_pence: null }], '2026-05'),
    { charge: 3001, cost: null, profit: null, margin: '—' })
  assert.equal(maths.revenueFields(form({ cost: '-1' })), null)
  assert.equal(maths.revenueFields(form({ price: '1.0000001' })), null)
})

test('builder issues one atomic record, protects redacted costs and restricts forecast overrides', async () => {
  const permissions = { canBuild: true, role: 'none', canManageProfit: false }
  const requests = []
  const account = { user: { id: sam }, supabase: { from(table) {
    assert.equal(table, 'contacts')
    return { select() { return this }, eq(key, value) { this[key] = value; return this },
      maybeSingle() { return { data: this.company_id === company && this.id === alex && this.is_active ? { id: alex } : null } } }
  } } }
  const { issueBuilderQuote } = load('app/quotes/builder/issue', {
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
    '@/lib/priceAccess': { quotePermissions: async () => permissions },
    '@/lib/quoteActions': load('lib/quoteActions'),
    '@/lib/quoteIssue': load('lib/quoteIssue', { '@/lib/authPolicy': load('lib/authPolicy') }),
    '@/lib/quoteCatalogue': { readCatalogue: async () => ({ products: [
      { id: 'product', agent: true, sell: 32, cost: 9.016 }, { id: 'private', agent: false, sell: 13, cost: 6 },
    ] }) },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => ({ rpc(name, args) {
      assert.equal(name, 'record_builder_quote')
      requests.push(args)
      return { data: id(4) }
    } }) },
  })
  const quote = { company_id: company, contact_id: alex, quote_number: 'Cust001', issued_on: '2026-12-16',
    one_off_value: 0, subscription_value: 30.02, notes: 'Customer copy' }
  const item = { productId: 'product', name: 'Seats', quantity: 3, cost: 1000, price: 10.005, term: 12 }
  assert.ok((await issueBuilderQuote(quote, '2', [item])).error)
  assert.ok((await issueBuilderQuote({ ...quote, company_id: sam }, '', [item])).error)
  assert.ok((await issueBuilderQuote(quote, '', [{ ...item, term: 2 }])).error)
  permissions.canBuild = false
  assert.ok((await issueBuilderQuote(quote, '', [item])).error)
  assert.equal(requests.length, 0)
  permissions.canBuild = true
  const result = await issueBuilderQuote(quote, '', [item, { ...item, price: 0, productId: 'private' }, { ...item, price: 0, productId: null }])
  assert.deepEqual(result, { id: id(4) })
  assert.deepEqual(requests[0].p_items.map(i => i.cost), [9.016, null, null])
  assert.equal(requests[0].p_quote.notes, 'Customer copy')
  assert.equal(requests[0].p_actor, sam)
  assert.equal(requests[0].p_quote.chase_due_date, '2026-12-23')
  assert.equal(requests[0].p_amount, null)
  permissions.canManageProfit = true
  permissions.role = 'editor'
  await issueBuilderQuote(quote, '12.88', [{ ...item, cost: 8.123456 }])
  assert.equal(requests[1].p_items[0].cost, 8.123456)
  assert.equal(requests[1].p_items[0].price, 10.005)
  assert.equal(requests[1].p_amount, 12.88)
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
      async in() { return { data: matches } }, range() { return { data: [], returns: () => ({ data: [] }) } },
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
    ...revenueModules,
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
    assert.equal(await f.customerRevenue(company), null)
    assert.equal(await f.customerDashboard('2026-12'), null)
    assert.equal(await f.customerValues(), null)
    assert.equal(await f.wonRevenueNotice(id(5)), null)
    assert.match(await f.changeRevenue(company, form(), id(5), id(6), false, id(7)), /Administrator/)
    assert.match(await f.changeRevenue(company, form()), /Administrator/)
    assert.match(await f.changeRevenue(company, form(), id(5), id(6), true), /Administrator/)
  }
  assert.equal(f.adminCalls(), 0)
  f.account.direct = { administrator: true }
  assert.equal(await f.customerRevenue(), null)
  assert.equal(await f.customerRevenue('bad'), null)
  assert.equal(await f.customerDashboard('2026-13'), null)
  assert.deepEqual(await f.customerRevenue(company), { lines: [], canAdd: false })
  assert.match(await f.changeRevenue(company, form()), /no longer available/)
})
test('won lines require a visible quote and company, even during deferred onboarding', async () => {
  const quote = { id: id(5), company_id: company, companies: { company_name: 'Sample Ltd' } }
  const line = { id: id(6), quote_id: quote.id, company_id: company, quote_number: 'Cust001', cost_pence: null }
  let visible = true
  let reads = 0
  const account = { direct: { administrator: true }, supabase: { from(table) {
    return {
      select() { return this }, or() { return this }, order() { return this },
      eq(key, value) { this[key] = value; return this },
      range() {
        if (table === 'companies') return { data: [] }
        assert.equal(table, 'quotes')
        assert.equal(this.status, 'won')
        return { returns: () => ({ data: visible && (!this.id || this.id === quote.id) ? [quote] : [] }) }
      },
      maybeSingle() { return { data: null } },
    }
  } } }
  const admin = { from(table) {
    assert.equal(table, 'won_quote_revenue')
    reads++
    return {
      select() { return this }, order() { return this }, range() { return this },
      in(key, values) { assert.equal(key, 'quote_id'); assert.deepEqual(values, [quote.id]); return this },
      returns() { return { data: [line, { ...line, company_id: sam }, { ...line, quote_id: alex }] } },
    }
  } }
  const api = load('app/customers/revenueActions', {
    ...revenueModules,
    '@/lib/authPolicy': load('lib/authPolicy'), '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => admin },
  })
  assert.deepEqual(await api.customerRevenue(company), { lines: [{ ...line, company_name: 'Sample Ltd' }], canAdd: false })
  assert.match(await api.wonRevenueNotice(quote.id), /1 item.*missing costs/)
  visible = false
  assert.deepEqual(await api.customerRevenue(company), { lines: [], canAdd: false })
  assert.match(await api.changeRevenue(company, form(), line.id, id(7), false, quote.id), /no longer/)
  assert.equal(reads, 2)
})

test('customer value counts twelve billing months, exact quantities, annual renewals and one-offs only when scheduled', () => {
  const accounts = [company, alex, sam].map(id => ({ id }))
  const ongoing = { company_id: company, cycle: 'monthly', first_month: '2026-01-01', quantity: 3, price_pence: 1000.5, cost_pence: null }
  const once = { ...ongoing, quantity: 1, price_pence: 4100, cycle: 'one-off' }
  const lines = [
    ongoing,
    { ...ongoing, first_month: '2027-09-01', last_month: '2027-10-01' },
    { ...once, first_month: '2026-11-01' }, { ...once, first_month: '2026-12-01' },
    { ...once, first_month: '2027-11-01' }, { ...once, first_month: '2027-12-01' },
    { ...once, company_id: alex, cycle: 'annual', first_month: '2025-02-01' },
    { ...once, company_id: alex, cycle: 'annual', last_month: '2026-12-01' },
    { ...once, company_id: alex, first_month: '2027-02-01', price_pence: -300 },
    { ...ongoing, company_id: id(9) },
  ]
  const values = maths.scheduledValues(accounts, lines, '2026-12')
  assert.deepEqual(values, { first: '2026-12', last: '2027-11',
    byCustomer: { [company]: 3002 * 14 + 8200, [alex]: 3800, [sam]: 0 }, total: 3002 * 14 + 12000 })
})

test('dashboard weights margin by charges, includes contract and item expiries and flags missing costs', () => {
  const accounts = [{ id: company, company_name: 'A', customer_contract_end: '2028-02-27' },
    { id: sam, company_name: 'B', customer_contract_end: null }]
  const support = { id: id(4), company_id: company, name: 'Support', cycle: 'monthly', first_month: '2026-10-01',
    last_month: '2028-02-01', quantity: 1, price_pence: 9000, cost_pence: 8000 }
  const product = { ...support, id: id(5), name: 'Laptop', company_id: sam, cycle: 'one-off', last_month: null,
    end_date: '2027-01-15', price_pence: 1000, cost_pence: 0 }
  const deferred = { ...support, id: id(6), company_id: alex, company_name: 'Deferred', first_month: '2027-01-01',
    cost_pence: null, last_month: null, quote_id: id(7) }
  const rows = [support, product, deferred]
  const overview = maths.revenueOverview(accounts, rows, '2026-10')
  assert.deepEqual(overview.total, { charge: 10000, cost: 8000, profit: 2000, margin: '20.0%' })
  assert.equal(overview.billedCompanies, 2)
  assert.deepEqual(overview.missingCosts, [])
  assert.deepEqual(overview.expiries.map(row => [row.company, row.name, row.end]), [
    ['B', 'Laptop', '2027-01-15'], ['A', 'Customer contract', '2028-02-27'], ['A', 'Support', '2028-02-29'],
  ])
  const later = maths.revenueOverview(accounts, rows, '2027-01')
  assert.deepEqual(later.total, { charge: 18000, cost: null, profit: null, margin: '—' })
  assert.deepEqual(later.missingCosts, [{ id: alex, name: 'Deferred' }])
  assert.deepEqual(later.breakdown, [
    { id: company, name: 'A', billed: true, charge: 9000, cost: 8000, profit: 1000, margin: '11.1%' },
    { id: sam, name: 'B', billed: false, charge: 0, cost: 0, profit: 0, margin: '—' },
    { id: alex, name: 'Deferred', billed: true, charge: 9000, cost: null, profit: null, margin: '—' },
  ])
})

test('customer ranking sorts numerically, distinguishes margin from profit and handles losses and missing costs', () => {
  const summary = (name, cost, charge, billed = true) => ({ id: name, name, billed, ...maths.profitability(cost, charge) })
  const rows = [
    summary('Missing', null, 4000), summary('Big', 88000, 100000), summary('Loss', 700, 300),
    summary('Small', 1000, 2000), summary('Inactive', 0, 0, false), summary('Free', 50, 0),
  ]
  const order = (key, desc = true) => maths.sortCustomerSummaries(rows, key, desc).map(r => r.name)
  assert.deepEqual(order('profit'), ['Big', 'Small', 'Free', 'Loss', 'Missing', 'Inactive'])
  assert.deepEqual(order('profit', false), ['Loss', 'Free', 'Small', 'Big', 'Missing', 'Inactive'])
  assert.deepEqual(order('margin'), ['Small', 'Big', 'Loss', 'Free', 'Missing', 'Inactive'])
  assert.deepEqual(order('charge'), ['Big', 'Missing', 'Small', 'Loss', 'Free', 'Inactive'])
  assert.deepEqual(order('cost', false), ['Free', 'Loss', 'Small', 'Big', 'Missing', 'Inactive'])
  assert.deepEqual(order('name', false), ['Big', 'Free', 'Inactive', 'Loss', 'Missing', 'Small'])
  assert.equal(rows[0].name, 'Missing')
  const tied = [summary('A', 99999, 100000), summary('B', 99998, 100000)]
  assert.equal(tied[0].margin, tied[1].margin)
  assert.equal(maths.sortCustomerSummaries(tied, 'margin', true)[0].name, 'B')
})

test('manual one-off saves without a recurring last month and contributes to exactly one customer bill', async () => {
  const client = fetch => createClient('https://fixture.invalid', 'test', { global: { fetch }, auth: { persistSession: false } })
  const visible = client(async () => Response.json([{ id: company }]))
  let saved
  const admin = client(async (request, options) => {
    assert.ok(new URL(request).pathname.endsWith('/customer_revenue'))
    assert.equal(options.method, 'POST')
    saved = JSON.parse(options.body)
    return Response.json([{ id: id(4) }])
  })
  const api = load('app/customers/revenueActions', { ...revenueModules, '@/lib/authPolicy': load('lib/authPolicy'),
    '@/lib/userSettingsServer': { getSettingsAccount: async () => ({ user: { id: sam }, direct: { administrator: true }, supabase: visible }) },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => admin },
  })
  for (const end_date of ['', '2027-02-03']) {
    assert.equal(await api.changeRevenue(company, form({ cycle: 'one-off', first: '2026-12', end_date, price: '10.005', cost: '7' })), '')
    assert.equal(saved.cycle, 'one-off')
    assert.equal(saved.last_month, null)
    assert.equal(saved.end_date, end_date || null)
    const customers = [{ id: company, company_name: 'A' }]
    const inMonth = maths.revenueOverview(customers, [saved], '2026-12')
    assert.deepEqual(inMonth.breakdown[0], { id: company, name: 'A', billed: true, charge: 2001, cost: 1400, profit: 601, margin: '30.0%' })
    assert.equal(maths.revenueOverview(customers, [saved], '2027-01').breakdown[0].charge, 0)
    assert.equal(maths.scheduledValues(customers, [saved], '2026-12').total, 2001)
  }
})

test('profile reads are scoped on the server and the customer directory receives only scheduled values', async () => {
  const client = fetch => createClient('https://fixture.invalid', 'test', { global: { fetch }, auth: { persistSession: false } })
  const companies = [{ id: company, company_name: 'One' }, { id: sam, company_name: 'Two' }]
  const line = { id: id(7), company_id: company, name: 'Support', first_month: '2026-12-01',
    cycle: 'monthly', quantity: 1, price_pence: 2000, cost_pence: 1000 }
  const won = { ...line, cycle: 'one-off', id: id(8), quote_id: id(6) }
  let scope = company
  const visible = client(async input => {
    const url = new URL(input)
    const quote = url.pathname.endsWith('/quotes')
    assert.equal(url.searchParams.get(quote ? 'company_id' : 'id'), scope ? 'eq.' + scope : null)
    if (!quote) return Response.json(companies)
    assert.equal(url.searchParams.get('status'), 'eq.won')
    return Response.json([{ id: id(6), company_id: company, companies: companies[0] }])
  })
  const admin = client(async input => {
    const url = new URL(input)
    if (url.pathname.endsWith('/won_quote_revenue')) return Response.json([won, { ...won, company_id: sam }])
    assert.equal(url.searchParams.get('company_id'), 'in.(' + (scope || [company, sam].join(',')) + ')')
    return Response.json([line, { ...line, id: id(9), company_id: sam }])
  })
  const api = load('app/customers/revenueActions', { ...revenueModules, '@/lib/authPolicy': load('lib/authPolicy'),
    '@/lib/userSettingsServer': { getSettingsAccount: async () => ({ direct: { administrator: true }, supabase: visible }) },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => admin },
  })
  assert.deepEqual(await api.customerRevenue(company), { canAdd: true, lines: [line, { ...won, company_name: 'One' }] })
  scope = ''
  assert.deepEqual(await api.customerValues(), { first: '2026-12', last: '2027-11', byCustomer: { [company]: 26000, [sam]: 24000 }, total: 50000 })
  const dashboard = await api.customerDashboard('2026-12')
  assert.equal(dashboard.total.charge, 6000)
  assert.deepEqual(dashboard.breakdown.map(row => [row.id, row.cost, row.charge, row.profit, row.margin]), [
    [company, 2000, 4000, 2000, '50.0%'], [sam, 1000, 2000, 1000, '50.0%'],
  ])
  assert.equal('lines' in dashboard, false)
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
