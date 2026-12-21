'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { uuid } from '@/lib/authPolicy'
import { quoteProductFields, type QuoteProduct } from '@/lib/customerRevenue'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { getSettingsAccount } from '@/lib/userSettingsServer'

type QuoteRef = { id: string; company_id: string; status: string }
type Change = { action: 'add'; line: number } | { action: 'edit' | 'remove'; id: string; revision: string }
const columns = 'id,line_number,name,quantity,cycle,term,cost_pence,price_pence,first_month,last_month,end_date,revision'
const stale = 'The quote or its products changed. Refresh the page before trying again.'
const unavailable = 'Could not access quote products. Check your connection and try again.'

async function access(quote: QuoteRef) {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return { error: 'Administrator access required.' } as const
  if (!uuid(quote?.id) || !uuid(quote.company_id) || typeof quote.status !== 'string') return { error: stale } as const
  // Check quote, company and the saved status through the caller's RLS before accessing any costs.
  const visible = await account.supabase.from('quotes').select('id,won_on,companies!inner(id)')
    .eq('id', quote.id).eq('company_id', quote.company_id).eq('status', quote.status).maybeSingle()
  if (!visible.data) return { error: visible.error ? unavailable : stale } as const
  const admin = createSupabaseAdminClient()
  if (!admin) return { error: unavailable } as const
  return { admin, actor: account.user.id, wonOn: visible.data.won_on }
}

export async function quoteProducts(quote: QuoteRef): Promise<{ products: QuoteProduct[]; error?: string }> {
  const context = await access(quote)
  if (!context.admin) return { products: [], error: context.error }
  const products: QuoteProduct[] = []
  for (let offset = 0; ; offset += 500) {
    const result = await context.admin.from('quote_revenue_items').select(columns).eq('quote_id', quote.id)
      .order('line_number').range(offset, offset + 499).returns<QuoteProduct[]>()
    if (result.error) return { products: [], error: unavailable }
    products.push(...result.data)
    if (result.data.length < 500) return { products }
  }
}

export async function changeQuoteProduct(quote: QuoteRef, change: Change, form: FormData):
  Promise<{ error: string } | { product: QuoteProduct | null }> {
  const context = await access(quote)
  if (!context.admin) return { error: context.error }
  const table = context.admin.from('quote_revenue_items')
  const adding = change?.action === 'add'
  if (adding ? !Number.isInteger(change.line) || change.line < 1 || change.line > 2147483647
    : !['edit', 'remove'].includes(change?.action) || !uuid(change.id) || !uuid(change.revision)) return { error: stale }

  if (change.action === 'remove') {
    const result = await table.delete().eq('quote_id', quote.id).eq('id', change.id).eq('revision', change.revision)
      .select('id').maybeSingle()
    if (result.error || !result.data) return { error: result.error ? unavailable : stale }
    revalidatePath('/customers')
    revalidatePath('/customers/dashboard')
    return { product: null }
  }

  const fields = quoteProductFields(form)
  if (!fields || (adding && !fields.schedule)) return { error: 'Check the product, quantity, billing, cost and selling price.' }
  if (fields.schedule?.end_date && context.wonOn && fields.schedule.end_date < context.wonOn) {
    return { error: 'Choose an end date on or after the win date.' }
  }
  let dates = {}
  if (!adding && !fields.schedule && form.has('end_date')) {
    const current = await context.admin.from('quote_revenue_items').select('first_month,cycle')
      .eq('quote_id', quote.id).eq('id', change.id).eq('revision', change.revision).maybeSingle()
    if (!current.data?.first_month) return { error: stale }
    const end = fields.customEnd
    if (end && end < current.data.first_month) return { error: 'The end date is before the first billing month.' }
    dates = { end_date: end, last_month: end && current.data.cycle !== 'one-off' ? end.slice(0, 7) + '-01' : null }
  }
  const values = { ...fields.values, ...fields.schedule, ...dates, updated_by: context.actor, revision: randomUUID() }
  // The unique quote_id/line_number pair also guards a repeated submission.
  // Preserve the start and frequency of custom schedules set in Revenue & margins.
  const query = adding
    ? table.insert({ ...values, quote_id: quote.id, line_number: change.line })
    : table.update(values).eq('quote_id', quote.id).eq('id', change.id).eq('revision', change.revision)
  const scoped = adding ? query : fields.schedule ? query.is('first_month', null) : query.not('first_month', 'is', null)
  const result = await scoped.select(columns).maybeSingle<QuoteProduct>()
  if (result.error && result.error.code !== '23505') return { error: unavailable }
  if (result.data) {
    revalidatePath('/customers')
    revalidatePath('/customers/dashboard')
  }
  return result.data ? { product: result.data } : { error: stale }
}
