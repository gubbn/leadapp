import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { calculate, customerCopy, newLine, readyToIssue, stale, recommendations, termsSnapshot } from '../lib/quoteBuilder.ts'
import { comparePrices, gatewayRates, paxRates, searchPaxProducts, suppliers } from '../lib/quoteSuppliers.ts'
import { mergePrices, priceError, priceRole, pricesOf, sellingCatalogue } from '../lib/priceList.ts'
import { appendLossReason, firstBillValue, formatProfitMargin, nextQuoteNumber, parseProfit, profitTotals } from '../lib/quoteActions.ts'

test('a dated loss reason is appended to the quote notes without replacing their contents', () => {
  const notes = '2 × licences\n\nTerms and conditions\nExisting wording'
  assert.equal(appendLossReason(notes, '  Over budget  ', '2026-12-21'), notes + '\n\nLost on 21/12/2026 — Over budget')
  assert.equal(appendLossReason(null, 'Went elsewhere', '2026-12-21'), 'Lost on 21/12/2026 — Went elsewhere')
  assert.equal(appendLossReason(notes, '  '), notes)
  assert.equal(appendLossReason(null, ''), null)
})

test('quote numbers retain customer code, padding and highest used suffix across manual entries', () => {
  assert.equal(nextQuoteNumber([]), '')
  assert.equal(nextQuoteNumber(['Existing', '001']), '')
  assert.equal(nextQuoteNumber(['Cust001']), 'Cust002')
  assert.equal(nextQuoteNumber(['Cust009', 'Cust002', 'Cust015', 'Other081']), 'Cust016')
  assert.equal(nextQuoteNumber(['old', 'C-0099']), 'C-0100')
  assert.equal(nextQuoteNumber(['A999']), 'A1000')
  assert.equal(nextQuoteNumber(['Q2-3']), 'Q2-004')
  assert.equal(nextQuoteNumber(['  C009  ', 'C008']), 'C010')
  assert.equal(nextQuoteNumber(['C9999999999999999']), 'C10000000000000000')
  assert.equal(nextQuoteNumber(['x'.repeat(97) + '999']), '')
})

test('forecasts support losses and distinguish zero from missing or invalid values', () => {
  assert.equal(parseProfit('  '), null)
  assert.equal(parseProfit('0.00'), 0)
  assert.equal(parseProfit('-13.65'), -13.65)
  assert.equal(parseProfit('9999999999.99'), 9999999999.99)
  for (const invalid of [false, null, {}, Infinity, 'NaN', '1e2', '123.001', '10000000000']) {
    assert.equal(parseProfit(invalid), undefined)
  }
})

test('quote margins use one-off sales plus one subscription payment, excluding VAT', () => {
  const sales = firstBillValue({ one_off_value: 120.10, subscription_value: 79.90 })
  assert.equal(sales, 200)
  assert.equal(firstBillValue({ one_off_value: null, subscription_value: 12.34 }), 12.34)
  assert.equal(firstBillValue({ one_off_value: 0.1, subscription_value: 0.2 }), 0.3)
  assert.equal(formatProfitMargin(50, sales), '25.0%')
  assert.equal(formatProfitMargin(0, sales), '0.0%')
  assert.equal(formatProfitMargin(-10, sales), '-5.0%')
  assert.equal(formatProfitMargin(10, 30), '33.3%')
  for (const missing of [null, undefined, NaN]) assert.equal(formatProfitMargin(missing, sales), '—')
  for (const invalid of [null, 0, -5, Infinity]) assert.equal(formatProfitMargin(10, invalid), '—')
})

test('profit follows live outcomes without double counting closed, missing or deleted quotes', () => {
  const quotes = ['issued', 'chased', 'won', 'lost', 'withdrawn', 'abandoned', 'issued', 'won']
    .map((status, i) => ({ id: String(i), status }))
  const amounts = { 0: 0.1, 1: 0.2, 2: -4.01, 3: 2, 4: 3, 5: 4, 6: 0, 7: null, deleted: 20 }
  assert.deepEqual(profitTotals(quotes, amounts), { forecast: 0.3, won: -4.01, missing: 1 })
  quotes[0].status = 'won'
  assert.deepEqual(profitTotals(quotes, amounts), { forecast: 0.2, won: -3.91, missing: 1 })
  quotes[0].status = 'lost'
  assert.deepEqual(profitTotals(quotes, amounts), { forecast: 0.2, won: -4.01, missing: 1 })
})

const make = (values = {}) => ({ ...newLine(), name: 'Test', pricing: 'fixed', ...values })
const draft = (...lines) => ({ reference: 'Q-001', date: '2026-12-16', vat: 20, message: '', lines })
// Public fixtures use synthetic numbers. The optional import test reads private values at runtime.
const demo = draft(make({ term: 12, quantity: 3, cost: 11.43, sell: 19 }), make({ cost: 0, sell: 150 }))

test('dashboard E32:E34 and G32 reconcile, including monthly and one-off profit', () => {
  const value = calculate(demo)
  assert.deepEqual(value.errors, [])
  assert.deepEqual(value.first, { net: 20700, tax: 4140, gross: 24840, profit: 17271 })
  assert.equal(formatProfitMargin(value.first.profit, value.first.net), '83.4%')
  assert.equal(value.monthly.profit, 2271)
  assert.equal(value.year.net, 83400)
  assert.equal(value.threeYears.net, 220200)
})

test('hardware uses fixed overrides, installation and freight with ex-VAT profit', () => {
  const value = calculate(draft(make({ cost: 350, sell: 425 }), make({ cost: 0, sell: 65 }), make({ cost: 14.83, sell: 30 })))
  assert.deepEqual(value.once, { net: 52000, tax: 10400, gross: 62400, profit: 15517 })
  assert.equal(value.year.net, value.once.net)
})

test('multiplier and sub-penny prices round at line level, including signed half pennies', () => {
  const value = calculate(draft(make({ pricing: 'uplift', cost: 12.75, multiplier: 1.16, quantity: 8 }), make({ sell: -1.005 })))
  assert.equal(value.rows[0].net, 11832)
  assert.equal(value.rows[1].net, -101)
  assert.equal(calculate(draft(make({ sell: 81.175 }))).first.net, 8118)
  assert.equal(calculate({ ...demo, vat: 0 }).first.tax, 0)
})

test('blocks incomplete prices, wrong quantities and invalid period discounts but permits free items', () => {
  for (const line of [make(), make({ sell: 1, quantity: 0 }), make({ sell: 1, quantity: 1.5 }), make({ sell: -15 }), make({ sell: false })]) {
    const d = draft(line)
    assert.equal(customerCopy(d, calculate(d)), null)
  }
  assert.equal(calculate(draft(make({ sell: 0 }))).errors.length, 0)
  assert.equal(calculate(draft(make({ sell: 10 }))).first.profit, null)
  assert.ok(calculate({ ...demo, vat: null }).errors.length)
})

test('a waived onboarding charge requires a 36-month recurring item', () => {
  const free = make({ pricing: 'offer', offer: 0, sell: 400 })
  assert.ok(calculate(draft(free)).errors.length)
  const value = calculate(draft(free, make({ term: 36, offer: 68, pricing: 'offer', quantity: 2 })))
  assert.deepEqual(value.errors, [])
  assert.equal(value.threeYears.net, 489600)
})

test('only the selected terms wording reaches the customer and a saved draft retains its chosen revision', () => {
  const template = { name: 'Private variant name', revision: 1, id: '00000000-0000-0000-0000-000000000002',
    body: 'Paragraph A.\n\nParagraph B.', updated_by: 'Internal staff ID' }
  const d = { ...demo, terms: termsSnapshot(template) }
  template.body = 'Updated paragraph'
  const restored = JSON.parse(JSON.stringify(d))
  const copy = customerCopy(restored, calculate(restored))
  assert.equal(copy.terms, 'Paragraph A.\n\nParagraph B.')
  assert.equal(readyToIssue(copy, 'Business', 'Contact'), true)
  assert.equal(readyToIssue(copy, '', 'Contact'), false)
  assert.doesNotMatch(JSON.stringify(copy), /Private variant|Internal staff|00000000|revision|Updated paragraph/)
  assert.equal(customerCopy({ ...d, terms: undefined }, calculate(d)).terms, '')
})

test('an incomplete or old draft remains previewable but cannot be printed or issued without a variant', () => {
  for (const terms of [undefined, null, {}, 'text', { id: 'invalid', revision: 1, name: 'Terms', body: 'No' },
    { id: '00000000-0000-0000-0000-000000000001', revision: 2, name: 'Terms', body: '  \n' }]) {
    const copy = customerCopy({ ...demo, terms }, calculate(demo))
    assert.ok(copy)
    assert.equal(readyToIssue(copy, 'Business', 'Contact'), false)
  }
})

test('customer copy excludes all internal fields and unselected private catalogue data', () => {
  const d = draft(make({ sell: 50, cost: 21.49, supplier: 'Do not share', sku: 'secret', note: 'Visible note' }))
  const text = JSON.stringify(customerCopy(d, calculate(d)))
  assert.doesNotMatch(text, /21\.49|profit|margin|cost|supplier|Do not share|secret|multiplier|key|checked|sku/i)
  assert.match(text, /Visible note/)
})

const products = [{ id: 'a', name: 'A', term: 12, sell: 20, cost: 15, agent: true, recommend: 'B' },
  { id: 'b', name: 'B', term: 12, sell: 15, cost: 13, agent: false, recommend: '' }]

test('manual quotes combine catalogue prices and custom lines without exposing private costs', () => {
  const book = sellingCatalogue({ rates: { vat: 20 }, products })
  const line = newLine(book.products[0])
  const quote = draft({ ...line, quantity: 3 }, make({ name: 'Setup', sell: 25 }))
  const totals = calculate(quote)
  assert.deepEqual(totals.errors, [])
  assert.equal(totals.monthly.net, 6000)
  assert.equal(totals.once.net, 2500)
  assert.equal(totals.first.gross, 10200)
  assert.equal(line.cost, null)
  assert.deepEqual(customerCopy(quote, totals).lines.map(l => l.name), ['A', 'Setup'])
})

test('recommendations drop selected products and checks expire after 90 days', () => {
  assert.equal(recommendations([newLine(products[0])], products)[0].name, 'B')
  assert.deepEqual(recommendations(products.map(p => newLine(p)), products), [])
  assert.equal(stale('2026-01-01', '2026-04-01'), false)
  assert.equal(stale('2026-01-01', '2026-04-02'), true)
  assert.equal(stale(null, '2026-04-01'), true)
})

const query = { sku: 'TEST', quantity: 5, term: 12 }
const plan = { productId: 'abc', productName: 'Test', billingTerm: 'Monthly', commitmentTermInMonths: 12, type: 'Volume',
  rates: [{ partnerBuyRate: 20, endQuantityRange: 4, chargeType: 'Per Unit' },
    { partnerBuyRate: 19, startQuantityRange: 5, endQuantityRange: null, chargeType: 'Per Unit' }] }
test('Pax8 filters usage products, billing, commitment, unsupported rates and quantities', () => {
  const rates = paxRates([plan, ...[{ type: 'Tiered' }, { billingTerm: 'Annual' }, { commitmentTermInMonths: 36 },
    { currency: 'USD' }, { productId: 'different' }, { rates: [{ partnerBuyRate: 9, chargeType: 'Flat Rate' }] }]
    .map(p => ({ ...plan, ...p }))], 'abc', query)
  assert.deepEqual(rates.map(r => r.cost), [19])
})
test('gateway requires a like-for-like price in GBP before VAT', () => {
  const rate = { ...query, unitCost: 10, currency: 'GBP', vatIncluded: false }
  assert.equal(gatewayRates(rate, 'Example', query)[0].cost, 10)
  for (const mismatch of [{ quantity: 4 }, { term: 1 }, { sku: 'OTHER' }, { currency: 'USD' }, { unitCost: -1 }, { vatIncluded: true }]) {
    assert.deepEqual(gatewayRates({ ...rate, ...mismatch }, 'Example', query), [])
  }
})
test('mocked API comparison isolates supplier failures and never returns credentials', async t => {
  const original = { ...process.env }
  Object.assign(process.env, { PAX8_CLIENT_ID: 'test', PAX8_CLIENT_SECRET: 'private-token', PAX8_CURRENCY: 'GBP',
    QUOTE_SUPPLIERS_JSON: JSON.stringify([{ name: 'Other', url: 'https://example.invalid', token: 'private-token' }]) })
  t.after(() => {
    for (const key of ['PAX8_CLIENT_ID','PAX8_CLIENT_SECRET','PAX8_CURRENCY','QUOTE_SUPPLIERS_JSON']) {
      if (key in original) process.env[key] = original[key]
      else delete process.env[key]
    }
  })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === 'https://api.pax8.com/v1/token') {
      assert.equal(JSON.parse(init.body).audience, 'https://api.pax8.com')
      return Response.json({ access_token: 'private-token', expires_in: 86400 })
    }
    if (url.startsWith('https://api.pax8.com/v1/products?')) {
      assert.equal(init.headers.Authorization, 'Bearer private-token')
      assert.equal(init.redirect, 'error')
      assert.deepEqual(Object.fromEntries(new URL(url).searchParams), { search: 'Suite & ID', page: '0', size: '15' })
      return Response.json({ content: [{ id: 'A', name: 'Suite', sku: 'SKU', private: 'private-token' }] })
    }
    if (url.endsWith('/abc/pricing') && init.headers.Authorization === 'Bearer private-token') return Response.json({ content: [plan] })
    throw Error('private-token')
  })
  process.env.PAX8_CURRENCY = 'USD'
  assert.equal(suppliers().pax, false)
  process.env.PAX8_CURRENCY = 'GBP'
  assert.deepEqual(await searchPaxProducts('Suite & ID'), [{ id: 'a', name: 'Suite', sku: 'SKU', vendorName: '', vendorSku: '' }])
  const results = await comparePrices(query, 'abc')
  assert.equal(results[0].rates[0].cost, 19)
  assert.ok(results[1].warning)
  assert.doesNotMatch(JSON.stringify(results), /private-token/)
})

const file = 'private/quote-catalogue.json'
test('price access is opt-in, uses confirmed accounts and ignores profile metadata', () => {
  const user = { id: '33333333-0000-0000-0000-000000000000', email: 'Name@Example.invalid', user_metadata: { role: 'editor' } }
  const access = { editors: ['name@example.invalid'], viewers: ['read@example.invalid'] }
  const confirmed = { ...user, email_confirmed_at: '2026-12-17T10:00:00Z' }
  assert.equal(priceRole(user, access), 'none')
  assert.equal(priceRole(confirmed, null), 'none')
  assert.equal(priceRole(confirmed, { editors: ['*'] }), 'none')
  assert.equal(priceRole(confirmed, access), 'editor')
  assert.equal(priceRole({ ...confirmed, is_anonymous: true }, access), 'none')
  assert.equal(priceRole({ ...confirmed, banned_until: '2099-01-01' }, access), 'none')
  assert.equal(priceRole({ ...confirmed, email: 'read@example.invalid' }, access), 'viewer')
  assert.equal(priceRole(confirmed, { viewers: [user.id] }), 'viewer')
})

test('only supported billing and finite six-decimal prices can be saved', () => {
  const valid = { cost: null, sell: 1.000001, multiplier: 1.25, offer: 0, term: 36 }
  assert.equal(priceError(valid, false), '')
  assert.equal(priceError({ ...valid, sell: -5 }, true), '')
  for (const fields of [{ cost: -3 }, { sell: -1 }, { sell: null }, { sell: '20' }, { offer: false },
    { term: 0 }, { multiplier: Infinity }, { cost: 1.0000001 }]) {
    assert.ok(priceError({ ...valid, ...fields }, false))
  }
})

test('a revision changes new lines while keeping the imported item, eligibility and saved lines intact', () => {
  const base = { rates: { vat: 20, device: 35, day: 350, multiplier: 1.15 }, products }
  const saved = newLine(products[0])
  const edited = mergePrices(base, [{ product_id: 'a', revision: 1, checked: '2026-12-17', changed_at: 'now',
    prices: { sell: 29, cost: 12, multiplier: 2, term: 36, offer: 0, name: 'Unexpected', agent: false } }])
  const product = edited.products[0]
  assert.equal(product.name, 'A')
  assert.equal(product.agent, true)
  assert.equal(product.revision, 1)
  assert.equal(product.checked, '2026-12-17')
  assert.equal(pricesOf(product).offer, 0)
  assert.equal(newLine(product).sell, 29)
  assert.equal(products[0].sell, 20)
  assert.equal(saved.sell, 20)
})

test('sales-only responses remove private rows, supplier costs, uplift, bundle and internal notes', () => {
  const projected = sellingCatalogue({ rates: { multiplier: 1.25 }, products: [
    { ...products[0], bundle: 'internal text', paxId: 'supplier-id', multiplier: 7.34, cost: 12.3456, recommend: 'confidential' },
    { ...products[1], name: 'private customer' },
  ] })
  assert.deepEqual(projected.products.map(p => p.name), ['A'])
  assert.doesNotMatch(JSON.stringify(projected), /internal text|supplier-id|7\.34|1\.25|12\.3456|private customer|confidential/)
  assert.equal(newLine(projected.products[0]).cost, null)
})

test('deletion survives workbook reloads and removes recommendations without changing saved quotes', () => {
  const base = { rates: { vat: 20 }, products: [
    { ...products[0], recommend: 'B, Installation' }, { ...products[1], agent: true },
  ] }
  const saved = newLine(base.products[1])
  const revision = { product_id: 'b', revision: 1, prices: { ...pricesOf(base.products[1]), deleted: true },
    checked: null, changed_at: '2026-12-17' }
  const book = mergePrices(base, [revision])
  assert.deepEqual(book.products.map(p => p.id), ['a'])
  assert.deepEqual(sellingCatalogue(book).products.map(p => p.id), ['a'])
  assert.deepEqual(recommendations([newLine(products[0])], book.products).map(r => r.name), ['Installation'])
  assert.equal(mergePrices(JSON.parse(JSON.stringify(base)), [revision]).products.length, 1)
  assert.equal(base.products[0].recommend, 'B, Installation')
  assert.equal(saved.name, 'B')
  assert.equal(saved.sell, 15)
  assert.equal(calculate(draft(saved)).monthly.net, 1500)
})

test('source workbook spot checks on the imported catalogue', { skip: !existsSync(file) }, () => {
  const { products, rates } = JSON.parse(readFileSync(file, 'utf8'))
  const row = n => products.find(p => p.source === n)
  assert.equal(products.length, 127)
  assert.equal(products.filter(p => p.paxId).length, 23)
  assert.ok(['device', 'day', 'multiplier', 'vat'].every(key => Number.isFinite(rates[key]) && rates[key] > 0))
  assert.equal(row(85).sell, null)
  assert.equal(row(113).sell, null)
  assert.ok(row(18).offer === Number((row(18).cost * rates.multiplier).toFixed(6)))
  assert.equal(row(59).offer, 0)
  assert.equal(row(105).agent, false)
  const first = calculate(draft(newLine(row(105), 3), newLine(row(61)))).first
  const pennies = (n, column, count) => Math.round(row(n)[column] * count * 100)
  assert.ok(first.net === pennies(105, 'sell', 3) + pennies(61, 'sell', 1))
  assert.ok(first.profit === first.net - pennies(105, 'cost', 3) - pennies(61, 'cost', 1))
})
