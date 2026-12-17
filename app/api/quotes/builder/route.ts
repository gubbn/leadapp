import { quoteAccount } from '@/lib/priceAccess'
import { validPaxId } from '@/lib/priceList'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { comparePrices } from '@/lib/quoteSuppliers'

function error(message: string, status = 400) {
  return Response.json({ error: message }, { status })
}

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return error('Expected JSON.', 415)
  if (Number(request.headers.get('content-length')) > 20000) return error('Request too large.', 413)
  const account = await quoteAccount()
  if (!account) return error('Please sign in again.', 401)
  if (!account.canBuild) return error('Access denied.', 403)
  const body = await request.json().catch(() => null)
  if (body?.action !== 'compare') return error('Unknown quote action.')
  if (account.role === 'none') return error('Supplier pricing access required.', 403)
  const { productId, quantity, term, sku } = body
  if (typeof sku !== 'string' || sku.length > 100 || !Number.isInteger(quantity) ||
    quantity < 1 || quantity > 100000 || ![1, 12, 24, 36].includes(term)) return error('Check SKU, quantity and billing.')
  // Editors can check a new mapping before saving the product.
  let id: string | null
  if (body.previewPaxId !== undefined) {
    if (account.role !== 'editor') return error('Price editing access required.', 403)
    if (body.previewPaxId !== null && !validPaxId(body.previewPaxId)) return error('Check the Pax8 product ID.')
    id = body.previewPaxId
  } else {
    const catalogue = await readCatalogue()
    id = catalogue?.products.find(p => p.id === productId)?.paxId ?? null
  }
  const results = await comparePrices({ sku: sku.trim(), quantity, term }, id)
  if (!results.length) return error('No configured supplier matches this line. Check the SKU and server configuration.')
  return Response.json({ results, checked: new Date().toISOString() })
}
