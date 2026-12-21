import type { QuoteProduct } from './customerRevenue'

export type SourceQuote = {
  id: string
  company_id: string
  quote_number: string
  issued_on: string
  status: string
}

export type PreviousProduct = Pick<QuoteProduct, 'id' | 'name' | 'quantity' | 'cost_pence' | 'price_pence' |
  'cycle' | 'term' | 'first_month'> & { quote_id: string }

export type ProductChoice = {
  id: string
  name: string
  quantity: number
  cost: number | null
  sell: number | null
  billing: string
  review?: boolean
  quote?: Omit<SourceQuote, 'company_id'>
}

export type ProductHistory = {
  products: ProductChoice[]
  withoutItems: Omit<SourceQuote, 'company_id'>[]
}

export const unitPounds = (pence: number | null) => pence === null ? null : Number((pence / 100).toFixed(6))

export function productFromQuote(line: PreviousProduct, source: SourceQuote): ProductChoice {
  const { id, quote_number, issued_on, status } = source
  return {
    id: line.id, name: line.name, quantity: line.quantity,
    cost: unitPounds(line.cost_pence), sell: unitPounds(line.price_pence),
    // A custom revenue schedule overrides the original term. Never reuse its dates.
    billing: line.cycle === 'monthly' && !line.first_month && line.term > 1 ? String(line.term) : line.cycle,
    quote: { id, quote_number, issued_on, status },
  }
}

export function matchesProductSearch(search: string, name: string, quote?: ProductChoice['quote']) {
  const text = [name, quote?.quote_number, quote?.status].join(' ').toLowerCase()
  const terms = search.trim().toLowerCase().split(/\s+/)
  return terms.every(term => text.includes(term))
}

export function termEnd(first: string, term: number) {
  if (![12, 24, 36].includes(term) || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(first)) return ''
  const date = new Date(first + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + term, 0)
  return date.getUTCFullYear() > 9999 ? '' : date.toISOString().slice(0, 10)
}
