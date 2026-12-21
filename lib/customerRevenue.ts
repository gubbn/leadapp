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
  revision: string
  quote_id?: string
  quote_number?: string
  company_name?: string
}

export function pence(value: string) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return null
  const [pounds, pennies = ''] = value.split('.')
  return Number(pounds) * 100 + Number(pennies.padEnd(2, '0'))
}

function quotedPence(value: string, signed = false) {
  if (!/^-?\d{1,8}(?:\.\d{1,6})?$/.test(value)) return null
  const pounds = Number(value)
  if (Math.abs(pounds) > 1e7 || (!signed && pounds < 0)) return null
  return Number((pounds * 100).toFixed(4))
}

export function revenueFields(form: FormData, quoted = false) {
  const read = (name: string) => String(form.get(name) ?? '').trim()
  const name = read('name')
  const cycle = read('cycle')
  const quantity = Number(read('quantity'))
  const cost = quoted ? quotedPence(read('cost')) : pence(read('cost'))
  const price = quoted ? quotedPence(read('price'), true) : pence(read('price'))
  const start = read('first')
  const end = cycle === 'one-off' ? '' : read('last')
  const month = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/
  if (!name || name.length > (quoted ? 200 : 120) || !['monthly', 'annual', 'one-off'].includes(cycle) ||
    !Number.isInteger(quantity) || quantity < 1 || quantity > 100000 || cost === null || price === null ||
    !month.test(start) || (end && (!month.test(end) || end < start))) return null
  return { name, cycle, quantity, cost_pence: cost, price_pence: price,
    first_month: start + '-01', last_month: end ? end + '-01' : null }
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

export function revenueAmounts(line: RevenueLine) {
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
