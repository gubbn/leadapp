'use server'

import { getSettingsAccount } from '@/lib/userSettingsServer'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { uuid } from '@/lib/authPolicy'
import { productFromQuote, type ProductChoice, type ProductHistory, type PreviousProduct, type SourceQuote } from '@/lib/productChoices'

// The builder's catalogue already merges current price revisions, custom items
// and deletions. Only send the fields needed to fill an admin product form.
export async function quotePriceList(): Promise<ProductChoice[] | null> {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const catalogue = await readCatalogue()
  if (!catalogue) return null
  return catalogue.products.filter(product => !product.deleted)
    .map(({ id, name, cost, sell, term, agent }) => ({
      id, name, cost, sell, quantity: 1, billing: term === 1 ? 'one-off' : String(term), review: !agent,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
}

export async function previousQuoteProducts(companyId: string, excludeId?: string): Promise<ProductHistory | null> {
  const account = await getSettingsAccount()
  const company = uuid(companyId)
  if (account?.direct?.administrator !== true || !company || (excludeId !== undefined && !uuid(excludeId))) return null
  const admin = createSupabaseAdminClient()
  if (!admin) return null
  const history: ProductHistory = { products: [], withoutItems: [] }
  // Resolve the permitted quote IDs with the signed-in user's company and quote policies.
  for (let offset = 0; ; offset += 100) {
    let query = account.supabase.from('quotes').select('id,company_id,quote_number,issued_on,status,companies!inner(id)')
      .eq('company_id', company)
    if (excludeId) query = query.neq('id', uuid(excludeId))
    const quotes = await query.order('issued_on', { ascending: false }).order('id')
      .range(offset, offset + 99).returns<SourceQuote[]>()
    if (quotes.error) return null
    if (!quotes.data.length) break
    const visible = quotes.data.filter(q => q.company_id === company && q.id !== excludeId)
    const byId = new Map(visible.map(q => [q.id, [] as PreviousProduct[]]))
    if (!byId.size) break
    for (let page = 0; ; page += 500) {
      const lines = await admin.from('quote_revenue_items')
        .select('id,quote_id,name,quantity,cost_pence,price_pence,cycle,term,first_month')
        .in('quote_id', [...byId.keys()]).order('quote_id').order('line_number')
        .range(page, page + 499).returns<PreviousProduct[]>()
      if (lines.error) return null
      for (const line of lines.data) byId.get(line.quote_id)?.push(line)
      if (lines.data.length < 500) break
    }
    for (const quote of visible) {
      const rows = byId.get(quote.id)!
      if (!rows.length) {
        const { id, quote_number, issued_on, status } = quote
        history.withoutItems.push({ id, quote_number, issued_on, status })
      }
      for (const row of rows) history.products.push(productFromQuote(row, quote))
    }
    if (quotes.data.length < 100) break
  }
  return history
}
