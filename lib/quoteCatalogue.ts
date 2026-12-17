import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Catalogue } from './quoteBuilder'
import { mergePrices, type PriceBook } from './priceList'
import { priceChanges } from './priceChanges'

export async function readCatalogue({ includeDeleted = false } = {}): Promise<PriceBook | null> {
  try {
    const source = process.env.QUOTE_CATALOGUE_JSON || await readFile(join(process.cwd(), 'private', 'quote-catalogue.json'), 'utf8')
    const data: Catalogue = JSON.parse(source)
    if (!Array.isArray(data.products) || !data.products.length || !Number.isFinite(data.rates?.vat)) return null
    return mergePrices(data, await priceChanges(), includeDeleted)
  } catch {
    return null
  }
}
