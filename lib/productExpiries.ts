import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { warrantyWeekEnd } from './warrantyImportHelpers'

export type ProductExpiry = {
  id: string
  company_id: string
  customer_name: string
  product_name: string
  expiry_date: string
}

type InternalExpiry = {
  id: string
  company_id: string
  name: string
  kind: string
  expiry_date: string
  companies: { company_name: string }
}

// This uses the signed-in user's RLS policies, even for administrators.
export async function weeklyInternalExpiries(db: SupabaseClient, today: string) {
  const items: InternalExpiry[] = []
  const end = warrantyWeekEnd(today)
  for (let offset = 0; ; offset += 100) {
    const result = await db.from('internal_company_items')
      .select('id,company_id,kind,name,expiry_date,companies!inner(company_name)')
      .gte('expiry_date', today).lte('expiry_date', end)
      .order('expiry_date').order('id').range(offset, offset + 99).returns<InternalExpiry[]>()
    if (result.error) return null
    items.push(...result.data)
    if (result.data.length < 100) return items
  }
}

// Server callers verify the administrator first. A failed query is distinct from no expiries.
export async function weeklyProductExpiries(admin: SupabaseClient, today: string, visible?: SupabaseClient) {
  const items: ProductExpiry[] = []
  const end = warrantyWeekEnd(today)
  for (let offset = 0; ; offset += 100) {
    const result = await admin.from('customer_product_expiries')
      .select('id,company_id,customer_name,product_name,expiry_date')
      .gte('expiry_date', today).lte('expiry_date', end)
      .order('expiry_date').order('customer_name').order('id')
      .range(offset, offset + 99).returns<ProductExpiry[]>()
    if (result.error) return null
    if (!result.data.length) break
    if (visible) {
      const ids = [...new Set(result.data.map(row => row.company_id))]
      const companies = await visible.from('companies').select('id').in('id', ids)
      if (companies.error) return null
      const permitted = new Set(companies.data.map(c => c.id))
      items.push(...result.data.filter(row => permitted.has(row.company_id)))
    } else items.push(...result.data)
    if (result.data.length < 100) break
  }
  return items
}
