import { quoteAccount } from '@/lib/priceAccess'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { appendPrice } from '@/lib/priceChanges'
import { mergePrices, priceError, pricesOf } from '@/lib/priceList'
import { quoteToday } from '@/lib/quoteActions'

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function GET() {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  return reply({ role: account.role, canBuild: account.canBuild })
}

const conflict = 'Someone else saved this product. Refresh the list and check their changes before saving again.'

export async function PATCH(request: Request) {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  if (account.role !== 'editor') return reply({ error: 'Price editing access required.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Invalid price request.' }, 400)
  const text = await request.text()
  if (text.length > 4096) return reply({ error: 'Request too large.' }, 413)
  let body
  try { body = JSON.parse(text) } catch { return reply({ error: 'Invalid JSON.' }, 400) }
  if (typeof body?.id !== 'string' || typeof body.check !== 'boolean' || !Number.isInteger(body.revision)) {
    return reply({ error: 'Missing product, revision or check status.' }, 400)
  }
  const book = await readCatalogue()
  if (!book) return reply({ error: 'Price list unavailable.' }, 503)
  const original = book.products.find(p => p.id === body.id)
  if (!original) return reply({ error: 'Unknown product.' }, 404)
  if (body.revision !== original.revision) return reply({ error: conflict }, 409)
  const error = priceError(body.prices, original.sell !== null && original.sell < 0)
  if (error) return reply({ error }, 400)
  const now = new Date()
  const revision = {
    product_id: original.id, revision: original.revision + 1,
    prices: pricesOf(body.prices), checked: body.check ? quoteToday(now) : null,
    changed_at: now.toISOString(), changed_by: account.userId,
  }
  try {
    if (!await appendPrice(revision)) return reply({ error: conflict }, 409)
  } catch {
    return reply({ error: 'The server could not save this price. Check price storage and try again.' }, 503)
  }
  const [product] = mergePrices({ rates: book.rates, products: [original] }, [revision]).products
  return reply({ product })
}
