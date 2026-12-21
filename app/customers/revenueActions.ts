'use server'

import { randomUUID } from 'node:crypto'
import { uuid } from '@/lib/authPolicy'
import { customerCompanyFilter } from '@/lib/companyTags'
import { effectiveEndDate, revenueFields, revenueOverview, scheduledValues, type RevenueCustomer, type RevenueLine } from '@/lib/customerRevenue'
import { warrantyToday } from '@/lib/warrantyImportHelpers'
import { revalidatePath } from 'next/cache'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { getSettingsAccount } from '@/lib/userSettingsServer'

const columns = 'id,company_id,name,cycle,quantity,cost_pence,price_pence,first_month,last_month,end_date,revision'
const unavailable = 'Revenue tracking is unavailable. Check the server settings and apply the customer and won quote revenue scripts.'

type Account = NonNullable<Awaited<ReturnType<typeof getSettingsAccount>>>
type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>
type VisibleQuote = { id: string; company_id: string; companies: { company_name: string } }

// Include wins even if the user postponed converting a lead to a customer.
// Require both quote and company visibility before reading their private lines.
async function wonLines(account: Account, admin: Admin, { quoteId, companyId }: { quoteId?: string; companyId?: string }) {
  const lines: RevenueLine[] = []
  for (let offset = 0; ; offset += 100) {
    let query = account.supabase.from('quotes').select('id,company_id,companies!inner(company_name)').eq('status', 'won')
    if (quoteId) query = query.eq('id', quoteId)
    if (companyId) query = query.eq('company_id', companyId)
    const quotes = await query.order('id').range(offset, offset + 99).returns<VisibleQuote[]>()
    if (quotes.error || (quoteId && !quotes.data.length)) return null
    if (!quotes.data.length) break
    const visible = new Map(quotes.data.filter(q => (!companyId || q.company_id === companyId) && (!quoteId || q.id === quoteId))
      .map(q => [q.id, q]))
    if (!visible.size) break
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
  const lines = admin && await wonLines(account, admin, { quoteId })
  if (!lines) return 'Check Revenue & margins on the company profile.'
  if (!lines.length) return 'No linked revenue yet. Add products and services on the quote record.'
  const count = lines.length === 1 ? '1 item is' : lines.length + ' items are'
  const missing = lines.some(line => line.cost_pence === null)
  return count + ' in Revenue & margins on the company profile.' + (missing ? ' Enter missing costs to see profit.' : '')
}

// Only aggregate views read multiple customers. Keep this helper private to the server.
async function loadRevenue(account: Account, companyId?: string) {
  const admin = createSupabaseAdminClient()
  if (!admin) return null
  const customers: RevenueCustomer[] = []
  const lines: RevenueLine[] = []
  // Only retrieve a customer's private data after verifying company visibility.
  for (let offset = 0; ; offset += 100) {
    let query = account.supabase.from('companies').select('id,company_name,customer_contract_end').or(customerCompanyFilter)
    if (companyId) query = query.eq('id', companyId)
    const companies = await query.order('id').range(offset, offset + 99)
    if (companies.error) return null
    if (!companies.data.length) break
    const visible = companies.data.filter(c => !companyId || c.id === companyId)
    if (!visible.length) break
    customers.push(...visible)
    const ids = new Set(visible.map(c => c.id))
    for (let page = 0; ; page += 500) {
      const result = await admin.from('customer_revenue').select(columns).in('company_id', [...ids])
        .order('id').range(page, page + 499).returns<RevenueLine[]>()
      if (result.error) return null
      lines.push(...result.data.filter(line => ids.has(line.company_id)))
      if (result.data.length < 500) break
    }
    if (companies.data.length < 100) break
  }
  const quoted = await wonLines(account, admin, { companyId })
  return quoted && { customers, lines: lines.concat(quoted) }
}

export async function customerRevenue(id: string): Promise<{ lines: RevenueLine[]; canAdd: boolean; error?: string } | null> {
  const companyId = uuid(id)
  if (!companyId) return null
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const data = await loadRevenue(account, companyId)
  if (!data) return { lines: [], canAdd: false, error: unavailable }
  return { lines: data.lines, canAdd: data.customers.length === 1 }
}

export async function customerDashboard(month: string) {
  if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const data = await loadRevenue(account)
  return data ? revenueOverview(data.customers, data.lines, month) : { error: unavailable }
}

export async function customerValues() {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const data = await loadRevenue(account)
  return data ? scheduledValues(data.customers, data.lines, warrantyToday().slice(0, 7)) : { error: unavailable }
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
  const data = remove ? null : revenueFields(form)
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
  revalidatePath('/customers')
  revalidatePath('/customers/dashboard')
  return ''
}
