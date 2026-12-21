import { pence as extendedPence } from './quoteBuilder'

export type RevenueLine = {
  id: string
  company_id: string
  name: string
  cycle: 'monthly' | 'annual' | 'one-off'
  quantity: number
  cost_pence: number | null
  price_pence: number
  first_month: string
  last_month: string | null
  end_date: string | null
  revision: string
  quote_id?: string
  quote_number?: string
  company_name?: string
}

export type QuoteProduct = Omit<RevenueLine, 'company_id' | 'first_month' | 'quote_id' | 'quote_number' | 'company_name'> & {
  first_month: string | null
  line_number: number
  term: number
}

// The won-quote view applies an end date only to terms longer than one.
// For uncommitted billing the cycle determines whether the charge repeats.
export const productBilling = [
  { value: 'one-off', label: 'One-off', cycle: 'one-off', term: 1 },
  { value: 'monthly', label: 'Monthly · ongoing', cycle: 'monthly', term: 1 },
  { value: '12', label: 'Monthly · 12 months', cycle: 'monthly', term: 12 },
  { value: '24', label: 'Monthly · 24 months', cycle: 'monthly', term: 24 },
  { value: '36', label: 'Monthly · 36 months', cycle: 'monthly', term: 36 },
  { value: 'annual', label: 'Annual', cycle: 'annual', term: 1 },
] as const

function quotedPence(value: string, signed = false) {
  if (!/^-?\d{1,8}(?:\.\d{1,6})?$/.test(value)) return null
  const pounds = Number(value)
  if (Math.abs(pounds) > 1e7 || (!signed && pounds < 0)) return null
  return Number((pounds * 100).toFixed(4))
}

function productFields(form: FormData) {
  const read = (key: string) => String(form.get(key) ?? '').trim()
  const name = read('name')
  const quantity = Number(read('quantity'))
  const cost = read('cost') ? quotedPence(read('cost')) : null
  const price = quotedPence(read('price'), true)
  if (!name || name.length > 200 || name.includes('\0') || !Number.isInteger(quantity) || quantity < 1 || quantity > 100000 ||
    (read('cost') && cost === null) || price === null) return null
  return { name, quantity, cost_pence: cost, price_pence: price }
}

export function quoteProductFields(form: FormData) {
  const values = productFields(form)
  if (!values) return null
  const read = (key: string) => String(form.get(key) ?? '').trim()
  const end = read('end_date')
  if (end && !validEndDate(end)) return null
  const billing = productBilling.find(option => option.value === read('billing'))
  if (read('billing') === 'custom') return { values, schedule: null, customEnd: end || null }
  return billing ? { values, schedule: { cycle: billing.cycle, term: billing.term, end_date: end || null } } : null
}

function validEndDate(date: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)) return false
  const day = new Date(date + 'T00:00:00Z')
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0, 10) === date
}

export function effectiveEndDate(line: Pick<RevenueLine, 'last_month' | 'end_date'>) {
  if (line.end_date || !line.last_month) return line.end_date ?? ''
  const last = new Date(line.last_month + 'T00:00:00Z')
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  return last.toISOString().slice(0, 10)
}

export function revenueFields(form: FormData) {
  const values = productFields(form)
  if (!values) return null
  const read = (name: string) => String(form.get(name) ?? '').trim()
  const cycle = read('cycle')
  const start = read('first')
  const date = read('end_date')
  if (date && (!validEndDate(date) || date < start + '-01')) return null
  const end = cycle === 'one-off' ? '' : date.slice(0, 7) || read('last')
  const month = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/
  if (!['monthly', 'annual', 'one-off'].includes(cycle) ||
    !month.test(start) || (end && (!month.test(end) || end < start))) return null
  return { ...values, cycle,
    first_month: start + '-01', last_month: end ? end + '-01' : null, end_date: date || null }
}

export function billed(line: RevenueLine, month: string) {
  const first = line.first_month.slice(0, 7)
  if (month < first || (line.last_month && month > line.last_month.slice(0, 7))) return false
  if (line.cycle === 'one-off') return month === first
  return line.cycle === 'monthly' || first.slice(5) === month.slice(5)
}

export function profitability(cost: number | null, charge: number) {
  if (cost === null) return { cost, charge, profit: null, margin: '—' }
  const profit = charge - cost
  return { cost, charge, profit, margin: charge > 0 ? (100 * profit / charge).toFixed(1) + '%' : '—' }
}

export function revenueAmounts(line: Pick<RevenueLine, 'cost_pence' | 'price_pence' | 'quantity'>) {
  const cost = line.cost_pence === null ? null : extendedPence(line.cost_pence / 100, line.quantity)
  return { cost, charge: extendedPence(line.price_pence / 100, line.quantity) }
}

export function revenueTotals(lines: RevenueLine[], month: string) {
  let cost: number | null = 0, charge = 0
  for (const line of lines) {
    if (!billed(line, month)) continue
    const amounts = revenueAmounts(line)
    cost = cost === null || amounts.cost === null ? null : cost + amounts.cost
    charge += amounts.charge
  }
  return profitability(cost, charge)
}

export type RevenueCustomer = { id: string; company_name: string; customer_contract_end: string | null }
export function scheduledValues(customers: Pick<RevenueCustomer, 'id'>[], lines: RevenueLine[], first: string) {
  const start = new Date(first + '-01T00:00:00Z')
  const months = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(start)
    date.setUTCMonth(date.getUTCMonth() + i)
    return date.toISOString().slice(0, 7)
  })
  const values = new Map(customers.map(customer => [customer.id, 0]))
  let total = 0
  for (const line of lines) {
    const current = values.get(line.company_id)
    if (current === undefined) continue
    const occurrences = months.filter(month => billed(line, month)).length
    const value = occurrences * extendedPence(line.price_pence / 100, line.quantity)
    values.set(line.company_id, current + value)
    total += value
  }
  return { first, last: months[11], byCustomer: Object.fromEntries(values), total }
}

export type CustomerExpiry = {
  companyId: string
  company: string
  itemId?: string
  name: string
  end: string
}

export type CustomerSummary = ReturnType<typeof profitability> & { id: string; name: string; billed: boolean }
export type SummaryColumn = 'name' | 'cost' | 'charge' | 'profit' | 'margin'

export function sortCustomerSummaries(rows: CustomerSummary[], column: SummaryColumn, descending: boolean) {
  const direction = descending ? -1 : 1
  const names = new Intl.Collator('en-GB', { sensitivity: 'base', numeric: true })
  function amount(row: CustomerSummary, field: Exclude<SummaryColumn, 'name'>) {
    if (field === 'margin') return row.profit !== null && row.charge > 0 ? row.profit / row.charge : null
    return row[field]
  }
  return [...rows].sort((a, b) => {
    const byName = names.compare(a.name, b.name) || a.id.localeCompare(b.id)
    if (column === 'name') return direction * byName
    // Keep accounts without a bill and unknown figures below comparable amounts, even for losses.
    if (a.billed !== b.billed) return a.billed ? -1 : 1
    const left = amount(a, column)
    const right = amount(b, column)
    if (left === null || right === null) return left === right ? byName : left === null ? 1 : -1
    return direction * (left - right) || byName
  })
}

// The dashboard needs aggregate finances and renewal links, never the underlying price list.
export function revenueOverview(customers: RevenueCustomer[], lines: RevenueLine[], month: string) {
  const groups = new Map<string, { name: string; items: RevenueLine[] }>()
  const expiries: CustomerExpiry[] = []
  for (const customer of customers) {
    groups.set(customer.id, { name: customer.company_name, items: [] })
    if (customer.customer_contract_end) expiries.push({
      companyId: customer.id, company: customer.company_name, name: 'Customer contract', end: customer.customer_contract_end,
    })
  }
  for (const line of lines) {
    // A won quote can start billing before its lead completes onboarding.
    const group = groups.get(line.company_id)
    const company = group?.name ?? line.company_name ?? 'Unnamed company'
    const end = effectiveEndDate(line)
    if (end) expiries.push({ companyId: line.company_id, company, itemId: line.id, name: line.name, end })
    if (!billed(line, month)) continue
    if (group) group.items.push(line)
    else groups.set(line.company_id, { name: company, items: [line] })
  }
  const breakdown: CustomerSummary[] = Array.from(groups, ([id, { name, items }]) => ({
    id, name, billed: items.length > 0, ...revenueTotals(items, month),
  }))
  expiries.sort((a, b) => a.end.localeCompare(b.end) || a.company.localeCompare(b.company) || a.name.localeCompare(b.name))
  return {
    total: revenueTotals(lines, month), billedCompanies: breakdown.filter(row => row.billed).length, expiries, breakdown,
    missingCosts: breakdown.filter(row => row.cost === null).map(({ id, name }) => ({ id, name })),
  }
}
