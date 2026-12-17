import type { Catalogue, Product } from './quoteBuilder'

export type PriceRole = 'editor' | 'viewer' | 'none'
type Account = { id: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean; banned_until?: string }
export function priceRole(user: Account, access: unknown): PriceRole {
  if (!user.id || user.is_anonymous || (user.banned_until && Date.parse(user.banned_until) > Date.now())) return 'none'
  const config = access as { editors?: unknown; viewers?: unknown } | null
  const email = user.email_confirmed_at ? user.email?.toLowerCase().trim() : undefined
  const allowed = (list: unknown) => Array.isArray(list) && list.some(value => {
    if (typeof value !== 'string') return false
    const key = value.trim().toLowerCase()
    return !!key && (key === user.id.toLowerCase() || (key.includes('@') && key === email))
  })
  return allowed(config?.editors) ? 'editor' : allowed(config?.viewers) ? 'viewer' : 'none'
}

export type Prices = Pick<Product, 'cost' | 'sell' | 'multiplier' | 'term' | 'offer'>
// Each latest revision is self-contained, including products created outside Excel.
type StoredPrices = Prices & {
  custom?: { name: string; restricted: boolean }
  paxId?: string | null
  deleted?: boolean
}
export type PriceRevision = {
  product_id: string
  revision: number
  prices: StoredPrices
  checked: string | null
  changed_at: string
  changed_by: string
}
export type PriceItem = Product & { revision: number; changedAt: string | null; deleted: boolean }
export type PriceBook = { rates: Catalogue['rates']; products: PriceItem[] }

export function cleanProductName(value: unknown) {
  if (typeof value !== 'string' || Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return ''
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ')
}

export function validPaxId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
}

export function blankProduct(): PriceItem {
  return {
    id: '', source: 0, name: '', bundle: '', recommend: '', review: '', paxId: null, agent: true,
    checked: null, changedAt: null, revision: 0, deleted: false, cost: null, sell: null, multiplier: null, term: 1, offer: null,
  }
}

export function pricesOf({ cost, sell, multiplier, term, offer }: Prices): Prices {
  return { cost, sell, multiplier, term, offer }
}

export function priceError(values: unknown, allowDiscount: boolean) {
  if (!values || typeof values !== 'object') return 'Enter the product prices.'
  const { cost, sell, term, multiplier, offer } = values as Prices
  const valid = (v: unknown, min = 0) => typeof v === 'number' && Number.isFinite(v) &&
    v >= min && v <= 10000000 && Number(v.toFixed(6)) === v
  if (!valid(sell, allowDiscount ? -10000000 : 0)) return 'Enter a valid selling price with up to six decimals.'
  if (cost !== null && !valid(cost)) return 'Enter a non-negative unit cost or leave it blank.'
  if (offer !== null && !valid(offer)) return 'Check the 36-month price or leave it blank.'
  if (multiplier !== null && !valid(multiplier)) return 'Enter a non-negative multiplier or leave it blank.'
  if (![1, 12, 24, 36].includes(term)) return 'Choose a valid billing term.'
  return ''
}

export function mergePrices(catalogue: Catalogue, changes: PriceRevision[], includeDeleted = false): PriceBook {
  const current = new Map(changes.map(change => [change.product_id, change]))
  const products: PriceItem[] = catalogue.products.map(p => {
    const change = current.get(p.id)
    if (!change || change.prices.custom) return { ...p, revision: 0, changedAt: null, deleted: false }
    return revisedItem(change, p)
  })
  for (const change of current.values()) {
    if (change.prices.custom) products.push(revisedItem(change))
  }
  if (includeDeleted) return { rates: catalogue.rates, products }
  const deletedNames = new Set(products.filter(p => p.deleted).map(p => cleanProductName(p.name).toLowerCase()))
  const active = products.filter(p => !p.deleted)
  // The workbook also recommends products by name, including free-text suggestions.
  if (deletedNames.size) {
    for (const p of active) {
      if (p.recommend) p.recommend = p.recommend.split(',')
        .filter(name => !deletedNames.has(cleanProductName(name).toLowerCase())).join(',')
    }
  }
  return { rates: catalogue.rates, products: active }
}

export function revisedItem(change: PriceRevision, imported?: Product): PriceItem {
  const { prices, product_id: id, checked, revision, changed_at: changedAt } = change
  const base = imported ?? blankProduct()
  const custom = prices.custom
  return {
    ...base, ...pricesOf(prices), id, checked, revision, changedAt, deleted: prices.deleted === true,
    name: custom ? custom.name : base.name,
    agent: custom ? custom.restricted === false : base.agent,
    paxId: prices.paxId === undefined ? base.paxId : prices.paxId,
    review: checked ? '' : base.review,
  }
}

// Build an explicit projection so fields introduced later cannot leak into sales-only quotes.
export function sellingCatalogue(book: Catalogue): Catalogue {
  return {
    rates: { device: book.rates.device, day: book.rates.day, vat: book.rates.vat, multiplier: 1 },
    products: book.products.filter(p => p.agent && p.sell !== null && p.sell >= 0)
      .map(({ id, name, sell, term, offer, checked, agent }) => ({
        id, name, sell, term, offer, checked, agent, cost: null, multiplier: null, paxId: null,
        bundle: '', recommend: '', source: 0, review: '',
      })),
  }
}
