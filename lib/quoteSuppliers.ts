export type Lookup = { sku: string; quantity: number; term: number }
export type Rate = { supplier: string; cost: number; stock: string; detail: string }
export type SupplierResult = { name: string; rates: Rate[]; warning?: string }
export type PaxProduct = { id: string; name: string; vendorName: string; sku: string; vendorSku: string }
type Supplier = { name: string; url: string; token: string }
type PaxRate = { partnerBuyRate: number; startQuantityRange?: number; endQuantityRange?: number | null; chargeType: string }
type PaxPlan = {
  productId: string; productName: string; billingTerm: string; type: string
  commitmentTermInMonths?: number; rates: PaxRate[]; currency?: string
}

function validCost(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e7
}

export function paxRates(content: PaxPlan[], id: string, query: Lookup): Rate[] {
  // Pax8 may include usage products and multiple billing/commitment options.
  // Annual prepayment, tiered pricing and flat charges are not comparable here.
  return content.flatMap(plan => {
    if (plan.productId !== id || (plan.currency && plan.currency !== 'GBP') ||
      !['Flat', 'Volume'].includes(plan.type) || !Array.isArray(plan.rates)) return []
    if (query.term === 1 ? plan.billingTerm !== 'One-Time'
      : plan.billingTerm !== 'Monthly' || plan.commitmentTermInMonths !== query.term) return []
    return plan.rates.flatMap(rate => {
      if (rate.chargeType !== 'Per Unit' || !validCost(rate.partnerBuyRate) ||
        query.quantity < (rate.startQuantityRange ?? 0) ||
        query.quantity > (rate.endQuantityRange ?? Infinity)) return []
      return [{ supplier: 'Pax8', cost: Number(rate.partnerBuyRate.toFixed(6)), stock: '',
        detail: [plan.productName, plan.billingTerm, query.term > 1 ? query.term + ' months' : ''].filter(Boolean).join(' · ') }]
    })
  })
}

export function gatewayRates(value: unknown, name: string, query: Lookup): Rate[] {
  const row = value as Record<string, unknown> | null
  if (!row || row.sku !== query.sku || row.term !== query.term || row.quantity !== query.quantity ||
    row.currency !== 'GBP' || row.vatIncluded !== false || !validCost(row.unitCost)) return []
  return [{ supplier: name, cost: Number(row.unitCost.toFixed(6)), stock: typeof row.stock === 'string' ? row.stock.slice(0, 80) : '', detail: query.sku }]
}

export function suppliers() {
  const pax = Boolean(process.env.PAX8_CLIENT_ID?.trim() && process.env.PAX8_CLIENT_SECRET?.trim() && process.env.PAX8_CURRENCY?.trim() === 'GBP')
  const gateways: Supplier[] = []
  let warning = ''
  try {
    const configured = JSON.parse(process.env.QUOTE_SUPPLIERS_JSON || '[]')
    if (!Array.isArray(configured) || configured.length > 8) throw Error()
    for (const entry of configured) {
      const url = new URL(entry.url)
      if (url.protocol !== 'https:' || url.username || url.password || typeof entry.name !== 'string' ||
        !entry.name.trim() || typeof entry.token !== 'string' || !entry.token.trim()) throw Error()
      gateways.push({ name: entry.name, url: url.href, token: entry.token })
    }
  } catch {
    warning = 'Review QUOTE_SUPPLIERS_JSON on the server.'
  }
  return { pax, gateways, warning }
}

async function getJSON(url: string, init: RequestInit) {
  const result = await fetch(url, {
    ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(9000),
  })
  if (!result.ok) throw Error('Supplier unavailable')
  return result.json()
}

const paxHost = 'https://api.pax8.com'
let token: { value: string; expires: number } | undefined
async function paxToken() {
  if (token && Date.now() < token.expires) return token.value
  const data = await getJSON(paxHost + '/v1/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: process.env.PAX8_CLIENT_ID?.trim(), client_secret: process.env.PAX8_CLIENT_SECRET?.trim(),
      grant_type: 'client_credentials', audience: paxHost }),
  })
  if (!data.access_token || typeof data.access_token !== 'string') throw Error()
  token = { value: data.access_token, expires: Date.now() + (Number(data.expires_in) - 60) * 1000 }
  return token.value
}

async function paxGet(path: string) {
  const access = await paxToken()
  return getJSON(paxHost + '/v1/products' + path, {
    headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' },
  })
}

export async function searchPaxProducts(search: string): Promise<PaxProduct[]> {
  const params = new URLSearchParams({ search, page: '0', size: '15' })
  const result = await paxGet('?' + params)
  if (!Array.isArray(result?.content)) throw Error('Invalid Pax8 response')
  const text = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 200) : ''
  return result.content.slice(0, 15).flatMap((p: Partial<PaxProduct>) => {
    if (!p?.id || typeof p.id !== 'string' || !text(p.name)) return []
    return [{ id: p.id.toLowerCase(), name: text(p.name), vendorName: text(p.vendorName),
      sku: text(p.sku), vendorSku: text(p.vendorSku) }]
  })
}

export async function comparePrices(query: Lookup, paxId: string | null) {
  const { pax, gateways } = suppliers()
  const tasks: Promise<SupplierResult>[] = []
  async function check(name: string, load: () => Promise<Rate[]>): Promise<SupplierResult> {
    try {
      const rates = await load()
      return rates.length ? { name, rates } : { name, rates, warning: 'No matching GBP unit price for this quantity and term.' }
    } catch {
      return { name, rates: [], warning: 'Lookup failed. Check credentials or try again.' }
    }
  }
  if (paxId && pax) tasks.push(check('Pax8', async () => {
    const result = await paxGet('/' + encodeURIComponent(paxId) + '/pricing')
    return paxRates(result.content, paxId, query)
  }))
  if (query.sku) for (const { name, url, token } of gateways) {
    tasks.push(check(name, async () => {
      const result = await getJSON(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ ...query, currency: 'GBP' }),
      })
      return gatewayRates(result, name, query)
    }))
  }
  return Promise.all(tasks)
}
