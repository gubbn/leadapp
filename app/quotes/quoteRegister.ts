import { duplicateQuote, parseProfit, profitError, type NewQuote, type QuoteProfits } from '@/lib/quoteActions'
import { supabase } from '@/lib/supabaseClient'

const profitUrl = '/api/quotes/profit'

export async function loadProfits(id?: string): Promise<{ amounts: QuoteProfits | null; notice?: string }> {
  try {
    const response = await fetch(profitUrl + (id ? '?id=' + encodeURIComponent(id) : ''), { cache: 'no-store' })
    if (response.status === 403 || response.status === 401) return { amounts: null }
    const result = await response.json()
    if (!response.ok) return { amounts: null, notice: result.error }
    return { amounts: result.amounts }
  } catch {
    return { amounts: null, notice: 'Could not load quote details. Refresh to try again.' }
  }
}

async function writeProfit(method: 'POST' | 'PATCH', body: object) {
  const response = await fetch(profitUrl, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Could not save profit. Try again.')
  return result
}

export async function saveProfit(id: string, profit: string): Promise<number | null> {
  return (await writeProfit('PATCH', { id, profit })).amount
}

export async function recordQuote(quote: NewQuote, profit = ''): Promise<string> {
  const amount = parseProfit(profit)
  if (amount === undefined) throw Error(profitError)
  if (amount !== null) return (await writeProfit('POST', { quote, profit })).id
  const { data, error } = await supabase.from('quotes').insert(quote).select('id').single()
  if (error) throw Error(error.code === '23505' ? duplicateQuote : error.message)
  return data.id
}

export function confirmQuoteDeletion(number: string, customer: string) {
  return window.confirm(`Permanently delete quote ${number} for ${customer}?\n\nThis stops follow-ups and removes any linked revenue entries for all months, including edits. This cannot be undone.`)
}

export async function deleteQuote(quote: { id: string; quote_number: string }) {
  const { data, error } = await supabase.from('quotes').delete()
    .eq('id', quote.id).eq('quote_number', quote.quote_number).select('id').maybeSingle()
  if (error) throw Error(error.message)
  if (!data) throw Error('The quote changed or could not be deleted. Refresh the page and try again.')
}
