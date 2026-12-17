import { createHash } from 'node:crypto'
import { quoteAccount } from '@/lib/priceAccess'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { appendPrice } from '@/lib/priceChanges'
import { cleanProductName, priceError, pricesOf, revisedItem, validPaxId, type PriceRevision } from '@/lib/priceList'
import { quoteToday } from '@/lib/quoteActions'

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function GET() {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  return reply({ role: account.role, canBuild: account.canBuild })
}

const conflict = 'This product has changed. Refresh the list and review it before trying again.'
const duplicate = 'That product name is already in use. Choose a different name or edit the existing product.'

export async function POST(request: Request) {
  return save(request, 'create')
}

export async function PATCH(request: Request) {
  return save(request, 'update')
}

export async function DELETE(request: Request) {
  return save(request, 'delete')
}

async function save(request: Request, operation: 'create' | 'update' | 'delete') {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  if (account.role !== 'editor') return reply({ error: 'Price editing access required.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Invalid price request.' }, 400)
  const text = await request.text()
  if (text.length > 4096) return reply({ error: 'Request too large.' }, 413)
  let body
  try { body = JSON.parse(text) } catch { return reply({ error: 'Invalid JSON.' }, 400) }
  const creating = operation === 'create'
  const restoring = operation === 'update' && body?.action === 'restore'
  const changingStatus = operation === 'delete' || restoring
  if (changingStatus && !account.canDelete) return reply({ error: 'Compass administrator access required.' }, 403)
  if ((!changingStatus && typeof body?.check !== 'boolean') ||
    (!creating && (typeof body?.id !== 'string' || !Number.isSafeInteger(body.revision) || body.revision < 0))) {
    return reply({ error: 'Missing product, revision or check status.' }, 400)
  }
  if (body.paxId !== undefined && body.paxId !== null && !validPaxId(body.paxId)) {
    return reply({ error: 'Check the Pax8 product ID.' }, 400)
  }
  if (body.restricted !== undefined && typeof body.restricted !== 'boolean') {
    return reply({ error: 'Check who can quote this product.' }, 400)
  }
  const name = cleanProductName(body.name)
  if (creating && (!name || name.length > 200)) return reply({ error: 'Enter a product name of up to 200 characters.' }, 400)
  const book = await readCatalogue({ includeDeleted: true })
  if (!book) return reply({ error: 'Price list unavailable.' }, 503)
  const original = creating ? undefined : book.products.find(p => p.id === body.id)
  if (!creating && !original) return reply({ error: 'Unknown product.' }, 404)
  if (original && (body.revision !== original.revision || Boolean(original.deleted) !== restoring)) {
    return reply({ error: conflict }, 409)
  }
  // The database's unique (product_id, revision) also rejects simultaneous creates.
  const canonical = name.toLowerCase()
  const id = original?.id ?? createHash('sha256').update('compass-product:' + canonical).digest('hex').slice(0, 12)
  const match = creating && book.products.find(p => p.id === id || cleanProductName(p.name).toLowerCase() === canonical)
  if (match) {
    if (match.deleted && account.canDelete) return reply({ error: 'Restore this item from Deleted products or choose another name.' }, 409)
    return reply({ error: duplicate }, 409)
  }
  const now = new Date()
  let prices: PriceRevision['prices']
  let checked: string | null
  if (changingStatus && original) {
    // Record a new revision from the trusted snapshot, even for unpriced workbook rows.
    prices = { ...pricesOf(original), paxId: original.paxId, deleted: !restoring }
    if (original.source === 0) prices.custom = { name: original.name, restricted: !original.agent }
    checked = original.checked
  } else {
    const error = priceError(body.prices, (original?.sell ?? 0) < 0)
    if (error) return reply({ error }, 400)
    prices = pricesOf(body.prices)
    if (!original || original.source === 0) {
      prices.custom = { name: original?.name ?? name, restricted: body.restricted ?? (original ? !original.agent : false) }
    }
    if (body.paxId !== undefined || original?.revision) {
      prices.paxId = body.paxId === undefined ? original?.paxId : body.paxId?.toLowerCase() ?? null
    }
    checked = body.check ? quoteToday(now) : null
  }
  const revision: PriceRevision = {
    product_id: id, revision: (original?.revision ?? 0) + 1,
    prices, checked,
    changed_at: now.toISOString(), changed_by: account.userId,
  }
  try {
    if (!await appendPrice(revision)) return reply({ error: creating ? duplicate : conflict }, 409)
  } catch {
    return reply({ error: 'The server could not save this price. Check price storage and try again.' }, 503)
  }
  return reply({ product: revisedItem(revision, original) }, creating ? 201 : 200)
}
