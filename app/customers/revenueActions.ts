'use server'

import { randomUUID } from 'node:crypto'
import { uuid } from '@/lib/authPolicy'
import { customerCompanyFilter } from '@/lib/companyTags'
import { effectiveEndDate, revenueFields, type RevenueLine } from '@/lib/customerRevenue'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { getSettingsAccount } from '@/lib/userSettingsServer'

const columns = 'id,company_id,name,cycle,quantity,cost_pence,price_pence,first_month,last_month,end_date,revision'
const unavailable = 'Revenue tracking is unavailable. Check the server settings and apply the customer and won quote revenue scripts.'

type Account = NonNullable<Awaited<ReturnType<typeof getSettingsAccount>>>
type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>
type VisibleQuote = { id: string; company_id: string; companies: { company_name: string } }

// Include wins even if the user postponed converting a lead to a customer.
// Require both quote and company visibility before reading their private lines.
async function wonLines(account: Account, admin: Admin, quoteId?: string) {
  const lines: RevenueLine[] = []
  for (let offset = 0; ; offset += 100) {
    let query = account.supabase.from('quotes').select('id,company_id,companies!inner(company_name)').eq('status', 'won')
    if (quoteId) query = query.eq('id', quoteId)
    const quotes = await query.order('id').range(offset, offset + 99).returns<VisibleQuote[]>()
    if (quotes.error || (quoteId && !quotes.data.length)) return null
    if (!quotes.data.length) break
    const visible = new Map(quotes.data.map(q => [q.id, q]))
    for (let page = 0; ; page += 500) {
      const result = await admin.from('won_quote_revenue').select(columns + ',quote_id,quote_number')
        .in('quote_id', [...visible.keys()]).order('id').range(page, page + 499).returns<RevenueLine[]>()
      if (result.error) return null
      for (const line of result.data) {
        const quote = visible.get(line.quote_id!)
        if (quote && quote.company_id === line.company_id) lines.push({ ...line, company_name: quote.companies.company_name })
      }
      if (result.data.length < 500) break
    }
    if (quotes.data.length < 100) break
  }
  return lines
}

export async function wonRevenueNotice(quoteId: string) {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true || !uuid(quoteId)) return null
  const admin = createSupabaseAdminClient()
  const lines = admin && await wonLines(account, admin, quoteId)
  if (!lines) return 'Check this quote in Customers → Revenue & margins.'
  if (!lines.length) return 'No linked revenue yet. Add products and services on the quote record.'
  const count = lines.length === 1 ? '1 item is' : lines.length + ' items are'
  const missing = lines.some(line => line.cost_pence === null)
  return count + ' in Customers → Revenue & margins.' + (missing ? ' Enter missing costs to see profit.' : '')
}

export async function customerRevenue(): Promise<{ lines: RevenueLine[]; error?: string } | null> {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const admin = createSupabaseAdminClient()
  if (!admin) return { lines: [], error: unavailable }
  const lines: RevenueLine[] = []
  // Only retrieve a customer's private data after verifying company visibility.
  for (let offset = 0; ; offset += 100) {
    const companies = await account.supabase.from('companies').select('id').or(customerCompanyFilter)
      .order('id').range(offset, offset + 99)
    if (companies.error) return { lines: [], error: unavailable }
    if (!companies.data.length) break
    for (let page = 0; ; page += 500) {
      const result = await admin.from('customer_revenue').select(columns).in('company_id', companies.data.map(c => c.id))
        .order('id').range(page, page + 499).returns<RevenueLine[]>()
      if (result.error) return { lines: [], error: unavailable }
      lines.push(...result.data)
      if (result.data.length < 500) break
    }
    if (companies.data.length < 100) break
  }
  const quoted = await wonLines(account, admin)
  if (!quoted) return { lines: [], error: unavailable }
  return { lines: lines.concat(quoted) }
}

export async function changeRevenue(companyId: string, form: FormData, id?: string, revision?: string, remove = false, quoteId?: string) {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return 'Administrator access required.'
  if (!uuid(companyId) || (remove && !id) || (id !== undefined && (!uuid(id) || !uuid(revision)))) return 'Invalid record.'
  if (quoteId !== undefined && (!id || !uuid(quoteId))) return 'Invalid quote.'
  const { data: company } = quoteId
    ? await account.supabase.from('quotes').select('id,companies!inner(id)').eq('id', quoteId)
      .eq('company_id', companyId).eq('status', 'won').maybeSingle()
    : await account.supabase.from('companies').select('id').eq('id', companyId).or(customerCompanyFilter).maybeSingle()
  if (!company) return 'This customer is no longer available.'
  const admin = createSupabaseAdminClient()
  if (!admin) return unavailable
  const rows = admin.from(quoteId ? 'quote_revenue_items' : 'customer_revenue')
  const data = remove ? null : revenueFields(form, !!quoteId)
  if (!remove && !data) return 'Check the product, quantity, amounts and billing months.'
  const values = { ...data, ...(quoteId ? {} : { company_id: companyId }), updated_by: account.user.id, revision: randomUUID() }
  if (quoteId && data) {
    const current = await admin.from('won_quote_revenue').select('first_month,last_month,end_date,cycle')
      .eq('company_id', companyId).eq('quote_id', quoteId).eq('id', id).eq('revision', revision).maybeSingle()
    if (!current.data) return 'This entry has changed. Refresh before editing.'
    // A price or cost adjustment alone should still follow any corrected win date.
    if (current.data.first_month === data.first_month && current.data.cycle === data.cycle &&
      effectiveEndDate(current.data) === effectiveEndDate(data)) {
      delete values.first_month
      delete values.last_month
      delete values.end_date
    }
  }
  const query = id ? (remove ? rows.delete() : rows.update(values))
    .eq(quoteId ? 'quote_id' : 'company_id', quoteId ?? companyId).eq('id', id).eq('revision', revision) : rows.insert(values)
  const result = await query.select('id').maybeSingle()
  if (result.error) return 'Could not save this entry. Check your connection and try again.'
  if (!result.data) return 'Someone else changed this record. Refresh before trying again.'
  return ''
}
