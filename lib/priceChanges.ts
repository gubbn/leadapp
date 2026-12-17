import 'server-only'

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createSupabaseAdminClient } from './supabaseAdmin'
import type { PriceRevision } from './priceList'

const directory = join(process.cwd(), 'private', 'price-changes')

function database() {
  if (process.env.QUOTE_PRICE_STORE === 'file' ||
    (!process.env.QUOTE_PRICE_STORE && !process.env.VERCEL && !process.env.QUOTE_CATALOGUE_JSON)) return null
  const db = createSupabaseAdminClient()
  if (!db) throw Error('Price database unavailable')
  return db
}

export async function priceChanges(): Promise<PriceRevision[]> {
  const db = database()
  if (db) {
    // A capped result would silently lose Compass products and revert workbook overrides.
    const rows: PriceRevision[] = []
    for (;;) {
      let page = db.from('current_quote_prices').select('*').order('product_id').limit(500)
      if (rows.length) page = page.gt('product_id', rows[rows.length - 1].product_id)
      const { data, error } = await page
      if (error || !data) throw Error('Cannot load price changes')
      rows.push(...data as PriceRevision[])
      if (data.length < 500) return rows
    }
  }

  // The Docker bind mount persists private revisions across restarts. Read only
  // the latest revision per product, retaining the previous files for audit.
  const latest = new Map<string, number>()
  const files = await readdir(directory).catch(e => {
    if (e.code === 'ENOENT') return []
    throw e
  })
  for (const name of files) {
    const match = /^([a-f0-9]{12})-([1-9]\d*)\.json$/.exec(name)
    if (match) latest.set(match[1], Math.max(latest.get(match[1]) ?? 0, Number(match[2])))
  }
  return Promise.all([...latest].map(async ([id, revision]) =>
    JSON.parse(await readFile(join(directory, id + '-' + revision + '.json'), 'utf8')) as PriceRevision))
}

// A unique revision prevents simultaneous saves from overwriting one another.
export async function appendPrice(change: PriceRevision) {
  if (!/^[a-f0-9]{12}$/.test(change.product_id) || !Number.isSafeInteger(change.revision) || change.revision < 1) throw Error('Invalid revision')
  const db = database()
  if (db) {
    const { error } = await db.from('quote_price_changes').insert(change)
    if (error?.code === '23505') return false
    if (error) throw Error('Cannot save price')
    return true
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  try {
    await writeFile(join(directory, change.product_id + '-' + change.revision + '.json'), JSON.stringify(change), { flag: 'wx', mode: 0o600 })
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw e
  }
}
