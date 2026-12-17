export type Product = {
  id: string
  source: number
  name: string
  cost: number | null
  sell: number | null
  multiplier: number | null
  term: number
  offer: number | null
  paxId: string | null
  bundle: string
  recommend: string
  checked: string | null
  agent: boolean
  review: string
}

export type Catalogue = {
  products: Product[]
  rates: { device: number | null; day: number | null; multiplier: number | null; vat: number }
}

export type Line = {
  key: string
  productId: string | null
  name: string
  quantity: number
  cost: number | null
  sell: number | null
  multiplier: number | null
  term: number
  pricing: 'fixed' | 'uplift' | 'offer'
  offer: number | null
  sku: string
  supplier: string
  checked: string | null
  stock: string
  note: string
}

export type Draft = {
  company: string
  contact: string
  deal: string
  reference: string
  date: string
  vat: number | null
  lines: Line[]
  message: string
}

export function newLine(product?: Product, quantity = 1): Line {
  return {
    key: crypto.randomUUID(), productId: product?.id ?? null, name: product?.name ?? '',
    quantity, term: product?.term ?? 1, cost: product?.cost ?? null, sell: product?.sell ?? null,
    multiplier: product?.multiplier ?? null, offer: product?.offer ?? null,
    pricing: product ? 'fixed' : 'uplift', checked: product?.checked ?? null,
    sku: '', supplier: '', stock: '', note: '',
  }
}

export const money = (amount: number) => new Intl.NumberFormat('en-GB', {
  style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 6,
}).format(amount)

export function stale(date: string | null, today: string) {
  return !date || !(Date.parse(today) - Date.parse(date) <= 90 * 86400000)
}

export function unitPrice(line: Line) {
  if (line.pricing === 'fixed') return line.sell
  if (line.pricing === 'offer') return line.offer
  if (line.multiplier === null || line.cost === null) return null
  return Number((line.cost * line.multiplier).toFixed(6))
}

// Keep sub-penny unit prices through multiplication. Round extended lines once,
// then sum integer pence. Round half away from zero, including discounts.
function pence(price: number, quantity: number) {
  const micros = Math.round(Math.abs(price) * 1_000_000)
  return Math.sign(price) * Math.round((micros * quantity) / 10_000)
}

export function calculate(draft: Draft) {
  const errors: string[] = []
  const vat = draft.vat
  if (vat === null || !Number.isFinite(vat) || vat < 0 || vat > 100 || Math.round(vat * 100) / 100 !== vat) {
    errors.push('Enter VAT between 0 and 100 with up to two decimal places.')
  }
  if (!draft.lines.length) errors.push('Add a product or service.')
  const oneOff = { net: 0, cost: 0, known: true }
  const monthly = { net: 0, cost: 0, known: true }
  const rows = draft.lines.map((line, i) => {
    const { name, cost, quantity, term } = line
    const price = unitPrice(line)
    const error = (reason: string) => errors.push(`Line ${i + 1} • ${reason}`)
    if (!name.trim()) error('Enter a description.')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) error('Check quantity.')
    if (![1, 12, 24, 36].includes(term)) error('Choose billing.')
    if (price === null || !Number.isFinite(price) || Math.abs(price) > 1e7 || Number(price.toFixed(6)) !== price) {
      error('Enter a valid unit price with up to six decimals.')
    }
    if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 1e7 || Number(cost.toFixed(6)) !== cost)) error('Check the unit cost.')
    if (line.pricing === 'uplift' && (line.multiplier === null || line.multiplier < 0)) error('Check the multiplier.')
    if (line.pricing === 'offer' && (term === 1
      ? !draft.lines.some(item => item.term === 36)
      : term !== 36)) error('This offer needs a 36-month commitment.')
    const net = price === null ? null : pence(price, quantity)
    const buy = cost === null ? null : pence(cost, quantity)
    const group = term === 1 ? oneOff : monthly
    group.net += net ?? 0
    group.cost += buy ?? 0
    if (buy === null) group.known = false
    if (Math.abs(net ?? 0) >= 1e12 || (buy ?? 0) >= 1e12) error('Amount exceeds the quote limit.')
    return { line, price, net, profit: net === null || buy === null ? null : net - buy }
  })
  if (oneOff.net < 0 || monthly.net < 0) errors.push('Discounts exceed the charges for this billing period.')
  if (oneOff.net >= 1e12 || monthly.net >= 1e12) errors.push('Quote exceeds the tracker limit.')
  const totals = (net: number, cost: number, known: boolean) => {
    const tax = Math.round(net * Math.round((vat ?? 0) * 100) / 10000)
    return { net, tax, gross: net + tax, profit: known ? net - cost : null }
  }
  const combined = (months: number) => totals(oneOff.net + monthly.net * months, oneOff.cost + monthly.cost * months, oneOff.known && monthly.known)
  return {
    errors, rows,
    once: totals(oneOff.net, oneOff.cost, oneOff.known),
    monthly: totals(monthly.net, monthly.cost, monthly.known),
    first: combined(1), year: combined(12), threeYears: combined(36),
  }
}

export function recommendations(lines: Line[], products: Product[]) {
  const chosen = new Set(lines.map(line => line.productId))
  const names = products.filter(p => chosen.has(p.id)).flatMap(p => p.recommend.split(',').map(s => s.trim()).filter(Boolean))
  return [...new Set(names)].flatMap(name => {
    const item = products.find(p => p.name.toLowerCase() === name.toLowerCase())
    return item && chosen.has(item.id) ? [] : [{ name, item }]
  })
}

export type Proposal = { items: { productId: string; quantity: number }[]; unmatched: string[] }
export function agentCatalogue(products: Product[]) {
  return products.filter(p => p.agent && p.sell !== null && p.sell >= 0).map(({ id, name, term }) => ({ id, name, term }))
}

export function proposalFrom(input: unknown, products: Product[]): Proposal {
  const data = input as Partial<Proposal> | null
  if (!Array.isArray(data?.items) || data.items.length > 50 ||
    !Array.isArray(data.unmatched) || data.unmatched.length > 50 ||
    data.unmatched.some(s => typeof s !== 'string' || s.length > 300) ||
    (!data.items.length && !data.unmatched.length)) throw Error('Expected items and unmatched requirements in the agent response.')
  const allowed = new Set(agentCatalogue(products).map(p => p.id))
  const items = data.items.map(item => {
    if (!item || !allowed.delete(item.productId) || !Number.isInteger(item.quantity) ||
      item.quantity < 1 || item.quantity > 100000) throw Error('Check the returned product IDs and quantities. Only one entry per available product is allowed.')
    return { productId: item.productId, quantity: item.quantity }
  })
  return { items, unmatched: data.unmatched }
}

export const instructions = 'Suggest a quote from this catalogue only. Match the requested products and quantities. Do not guess unclear requirements. Put questions and missing items in unmatched. Return only JSON of the form {"items":[{"productId":"exact id","quantity":1}],"unmatched":["question"]}. Combine identical items. Do not include prices, discounts or customer details.'

// Explicitly project only customer-visible fields for the print view and tracker.
export function customerCopy(draft: Draft, totals: ReturnType<typeof calculate>) {
  if (totals.errors.length) return null
  const summary = [totals.once, totals.monthly, totals.first].map(({ net, tax, gross }) => ({ net, tax, gross }))
  return {
    reference: draft.reference.trim(), date: draft.date, vat: draft.vat, message: draft.message.trim(),
    lines: totals.rows.map(({ line, price, net }) => ({
      name: line.name.trim(), quantity: line.quantity, term: line.term,
      price: price!, net: net!, note: line.note.trim(),
    })),
    summary,
  }
}

export type CustomerCopy = NonNullable<ReturnType<typeof customerCopy>>
