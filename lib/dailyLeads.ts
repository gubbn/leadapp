import type { SupabaseClient } from '@supabase/supabase-js'
import { readCompanyTags } from './companyTags'
import { addDays } from './todayActions'
import { warrantyToday as londonDate } from './warrantyImportHelpers'

export const leadTag = '#ben'
export type DailyLeadCount = { date: string; count: number }

export async function loadDailyLeads(client: SupabaseClient, endDate: string, signal: AbortSignal) {
  const days: DailyLeadCount[] = Array.from({ length: 7 }, (_, index) => ({
    date: addDays(endDate, index - 6),
    count: 0,
  }))
  const byDate = new Map(days.map(day => [day.date, day]))
  // UK midnight can be 23:00 UTC the previous day. Bucket by London date
  // so the extra hour at either end never counts towards the wrong day.
  const from = addDays(endDate, -7) + 'T23:00:00Z'
  const until = addDays(endDate, 1) + 'T00:00:00Z'

  let offset = 0
  while (true) {
    const { data, error, count } = await client.from('companies')
      .select('created_at,tags', { count: 'exact' })
      .gte('created_at', from).lt('created_at', until)
      .order('created_at').order('id').range(offset, offset + 499)
      .abortSignal(signal)
    if (error) throw error
    for (const company of data) {
      if (!company.created_at || !readCompanyTags(company.tags).includes(leadTag)) continue
      const day = byDate.get(londonDate(new Date(company.created_at)))
      if (day) day.count++
    }
    offset += data.length
    if (!data.length || (count === null ? data.length < 500 : offset >= count)) return days
  }
}
