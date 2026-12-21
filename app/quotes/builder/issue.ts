'use server'

import { getSettingsAccount } from '@/lib/userSettingsServer'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { quotePermissions } from '@/lib/priceAccess'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { addBusinessDays, duplicateQuote, parseProfit, profitError, type NewQuote } from '@/lib/quoteActions'
import { quoteIssueError } from '@/lib/quoteIssue'
import type { Line } from '@/lib/quoteBuilder'

type Item = Pick<Line, 'productId' | 'name' | 'quantity' | 'cost' | 'term'> & { price: number }
const validUnit = (value: unknown): value is number => typeof value === 'number' && Math.abs(value) <= 1e7 &&
  Number(value.toFixed(6)) === value
const invalid = { error: 'Check the quote products, quantities and prices before issuing.' }

export async function issueBuilderQuote(quote: NewQuote, profit: string, items: Item[]): Promise<{ id?: string; error?: string }> {
  const account = await getSettingsAccount()
  if (!account) return { error: 'Sign in again.' }
  const permissions = await quotePermissions(account)
  if (!permissions.canBuild) return { error: 'Quote builder access required.' }
  const amount = parseProfit(profit)
  if (amount === undefined) return { error: profitError }
  if (amount !== null && !permissions.canManageProfit) return { error: 'Only administrators can record a profit forecast.' }
  if (!Array.isArray(items) || !items.length || items.some(item =>
    typeof item?.name !== 'string' || !item.name.trim() || item.name.trim().length > 200 ||
    !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100000 ||
    ![1, 12, 24, 36].includes(item.term) || !validUnit(item.price))) return invalid

  const problem = await quoteIssueError(account.supabase, quote)
  if (problem) return { error: problem }
  const admin = createSupabaseAdminClient()
  const unavailable = { error: 'Could not record the quote and its products. Check docs/won-quote-revenue.sql and the server configuration.' }
  if (!admin) return unavailable

  // Sales-only users see a redacted catalogue. Never accept their supplied cost
  // or return private data to their browser, even when the price book is missing.
  const internal = permissions.role !== 'none'
  const book = !internal && items.some(item => item.productId) ? await readCatalogue() : null
  const costs = new Map(book?.products.filter(p => p.agent && p.sell !== null && p.sell >= 0).map(p => [p.id, p.cost]))
  const lines = []
  for (const item of items) {
    const { name, quantity, price, term, productId } = item
    const cost = internal ? item.cost : (productId && costs.get(productId)) ?? null
    if (cost !== null && (!validUnit(cost) || cost < 0)) return invalid
    lines.push({ name: name.trim(), quantity, price, cost, term })
  }

  const { data, error } = await admin.rpc('record_builder_quote', {
    p_quote: { ...quote, chase_due_date: addBusinessDays(quote.issued_on, 5) },
    p_amount: amount, p_actor: account.user.id, p_items: lines,
  })
  if (error?.code === '23505') return { error: duplicateQuote }
  if (error?.code === '22023') return invalid
  if (error || !data) return unavailable
  return { id: data }
}
