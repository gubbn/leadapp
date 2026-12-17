import { quoteAccount } from '@/lib/priceAccess'
import { validPaxId } from '@/lib/priceList'
import { searchPaxProducts, suppliers } from '@/lib/quoteSuppliers'

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  if (account.role !== 'editor') return reply({ error: 'Price editing access required.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Invalid search request.' }, 400)
  const body = await request.json().catch(() => null)
  const search = typeof body?.search === 'string' ? body.search.trim() : ''
  if (search.length < 2 || search.length > 100) return reply({ error: 'Enter a product name or SKU of 2 to 100 characters.' }, 400)
  if (!suppliers().pax) return reply({ error: 'Pax8 is not configured for GBP pricing.' }, 503)
  try {
    const products = await searchPaxProducts(search)
    return reply({ products: products.filter(p => validPaxId(p.id)) })
  } catch {
    return reply({ error: 'Pax8 search failed. Check the connection and credentials, then try again.' }, 502)
  }
}
