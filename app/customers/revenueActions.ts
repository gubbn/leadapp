'use server'

import { randomUUID } from 'node:crypto'
import { uuid } from '@/lib/authPolicy'
import { customerCompanyFilter } from '@/lib/companyTags'
import { revenueFields, type RevenueLine } from '@/lib/customerRevenue'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { getSettingsAccount } from '@/lib/userSettingsServer'

const columns = 'id,company_id,name,cycle,quantity,cost_pence,price_pence,first_month,last_month,revision'
const unavailable = 'Revenue tracking is unavailable. Check the server settings and docs/customer-revenue.sql.'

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
  return { lines }
}

export async function changeRevenue(companyId: string, form: FormData, id?: string, revision?: string, remove = false) {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return 'Administrator access required.'
  if (!uuid(companyId) || (remove && !id) || (id !== undefined && (!uuid(id) || !uuid(revision)))) return 'Invalid record.'
  const { data: company } = await account.supabase.from('companies').select('id').eq('id', companyId)
    .or(customerCompanyFilter).maybeSingle()
  if (!company) return 'This customer is no longer available.'
  const admin = createSupabaseAdminClient()
  if (!admin) return unavailable
  const rows = admin.from('customer_revenue')
  const data = remove ? null : revenueFields(form)
  if (!remove && !data) return 'Check the product, quantity, amounts and billing months.'
  const values = { ...data, company_id: companyId, updated_by: account.user.id, revision: randomUUID() }
  const query = id ? (remove ? rows.delete() : rows.update(values))
    .eq('company_id', companyId).eq('id', id).eq('revision', revision) : rows.insert(values)
  const result = await query.select('id').maybeSingle()
  if (result.error) return 'Could not save this entry. Check your connection and try again.'
  if (!result.data) return 'Someone else changed this record. Refresh before trying again.'
  return ''
}
