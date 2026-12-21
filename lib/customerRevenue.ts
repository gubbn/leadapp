export type RevenueLine = {
  id: string
  company_id: string
  name: string
  cycle: 'monthly' | 'annual' | 'one-off'
  quantity: number
  cost_pence: number
  price_pence: number
  first_month: string
  last_month: string | null
  revision: string
}

export function pence(value: string) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return null
  const [pounds, pennies = ''] = value.split('.')
  return Number(pounds) * 100 + Number(pennies.padEnd(2, '0'))
}

export function revenueFields(form: FormData) {
  const read = (name: string) => String(form.get(name) ?? '').trim()
  const name = read('name')
  const cycle = read('cycle')
  const quantity = Number(read('quantity'))
  const cost = pence(read('cost'))
  const price = pence(read('price'))
  const start = read('first')
  const end = cycle === 'one-off' ? '' : read('last')
  const month = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/
  if (!name || name.length > 120 || !['monthly', 'annual', 'one-off'].includes(cycle) ||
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

export function profitability(cost: number, charge: number) {
  const profit = charge - cost
  return { cost, charge, profit, margin: charge > 0 ? (100 * profit / charge).toFixed(1) + '%' : '—' }
}

export function revenueTotals(lines: RevenueLine[], month: string) {
  let cost = 0, charge = 0
  for (const line of lines) {
    if (!billed(line, month)) continue
    cost += line.cost_pence * line.quantity
    charge += line.price_pence * line.quantity
  }
  return profitability(cost, charge)
}
