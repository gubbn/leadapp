import type { SupabaseClient } from '@supabase/supabase-js'
import { readCompanyTags } from './companyTags'
import { addDays } from './todayActions'
import { warrantyToday as londonDate } from './warrantyImportHelpers'

export const leadTag = '#ben'
type Lead = { id: string; name: string; location: string | null; createdAt: string }
export type DailyLeadCount = { date: string; count: number; leads: Lead[] }

async function readLeads(client: SupabaseClient, start: string, end: string, signal: AbortSignal,
  report: { daily: (date: string, lead: Lead) => void } | { monthly: (date: string) => void }) {
  // UK midnight can be 23:00 UTC the previous day. Bucket by London date
  // so the extra hour at either end never counts towards the wrong day.
  const from = addDays(start, -1) + 'T23:00:00Z'
  const until = end + 'T00:00:00Z'

  let offset = 0
  while (true) {
    const companies = client.from('companies')
    const query = 'daily' in report
      ? companies.select('id,company_name,location,created_at,tags', { count: 'exact' })
      : companies.select('created_at,tags', { count: 'exact' })
    const { data, error, count } = await query
      .gte('created_at', from).lt('created_at', until)
      .order('created_at').order('id').range(offset, offset + 499)
      .abortSignal(signal)
    if (error) throw error
    for (const company of data) {
      if (!company.created_at || !readCompanyTags(company.tags).includes(leadTag)) continue
      const date = londonDate(new Date(company.created_at))
      if (date < start || date >= end) continue
      if ('monthly' in report) report.monthly(date)
      else if ('id' in company) report.daily(date, {
        id: company.id,
        name: company.company_name?.trim() || 'Unnamed company',
        location: company.location,
        createdAt: company.created_at,
      })
    }
    offset += data.length
    if (!data.length || (count === null ? data.length < 500 : offset >= count)) break
  }
}

export async function loadDailyLeads(client: SupabaseClient, endDate: string, signal: AbortSignal): Promise<DailyLeadCount[]> {
  const byDate = new Map<string, Lead[]>()
  for (let offset = -6; offset <= 0; offset++) byDate.set(addDays(endDate, offset), [])
  await readLeads(client, addDays(endDate, -6), addDays(endDate, 1), signal, {
    daily: (date, lead) => byDate.get(date)?.push(lead),
  })
  return Array.from(byDate, ([date, leads]) => ({ date, count: leads.length, leads }))
}

export async function loadMonthlyBenLeads(client: SupabaseClient, months: string[], signal: AbortSignal) {
  const counts: Record<string, number> = Object.fromEntries(months.map(month => [month, 0]))
  if (!months.length) return counts
  const last = new Date(months[months.length - 1] + '-01T00:00:00Z')
  last.setUTCMonth(last.getUTCMonth() + 1)
  await readLeads(client, months[0] + '-01', last.toISOString().slice(0, 10), signal, {
    monthly: date => {
      const key = date.slice(0, 7)
      if (key in counts) counts[key]++
    },
  })
  return counts
}
