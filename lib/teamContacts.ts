import type { SupabaseClient } from '@supabase/supabase-js'

export type ContactAgent = 'Maya' | 'Ben'
export type MonthOutreach = { contacts: number; followUps: number }
export type OutreachByMonth = Record<string, MonthOutreach | null>

type OutreachRow = {
  month_key: string
  first_contacts: number
  follow_ups: number
}

export async function loadBenOutreach(client: SupabaseClient, months: string[], signal: AbortSignal): Promise<OutreachByMonth> {
  if (!months.length) return {}
  const { data, error } = await client.rpc('ben_outreach_counts', {
    p_from: months[0] + '-01',
    p_through: months[months.length - 1] + '-01',
  }).abortSignal(signal)
  if (error) throw error

  // Only a successful read means a missing month had zero activity.
  const result: Record<string, MonthOutreach> = {}
  for (const month of months) {
    result[month] = { contacts: 0, followUps: 0 }
  }
  for (const row of data as OutreachRow[]) {
    if (result[row.month_key]) result[row.month_key] = {
      contacts: Number(row.first_contacts),
      followUps: Number(row.follow_ups),
    }
  }
  return result
}

type Activity = {
  id: string
  contact_id: string
  occurred_at: string
  activity_type: string
  companies: { id: string; company_name: string | null } | null
}

type ContactActivity = Activity & {
  contacts: { first_name: string | null; last_name: string | null; email: string | null } | null
}

export type ContactedPerson = {
  id: string
  name: string
  email: string | null
  activities: Activity[]
}

const ukDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric' })
const ukTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })

export function formatContactTime(occurredAt: string) {
  const instant = new Date(occurredAt)
  // The manual contact form stores past dates at UTC midnight without a time.
  return instant.toISOString().endsWith('T00:00:00.000Z')
    ? ukDate.format(instant)
    : `${ukDate.format(instant)} · ${ukTime.format(instant)}`
}

export async function loadContactedPeople(client: SupabaseClient, month: string, agent: ContactAgent, signal: AbortSignal) {
  const next = new Date(month + '-01T00:00:00Z')
  next.setUTCMonth(next.getUTCMonth() + 1)
  // Let PostgreSQL interpret both local midnights in the same zone as team_contact_counts.
  const from = month + '-01 00:00:00 Europe/London'
  const until = next.toISOString().slice(0, 10) + ' 00:00:00 Europe/London'
  const people = new Map<string, ContactedPerson>()
  let offset = 0
  while (true) {
    const { data, count, error } = await client.from('crm_activities')
      .select('id,contact_id,occurred_at,activity_type,contacts(first_name,last_name,email),companies(id,company_name)', { count: 'exact' })
      .eq('contact_agent', agent).not('contact_id', 'is', null)
      .gte('occurred_at', from).lt('occurred_at', until)
      .order('occurred_at', { ascending: false }).order('id')
      .range(offset, offset + 499).abortSignal(signal)
      .overrideTypes<ContactActivity[], { merge: false }>()
    if (error) throw error
    for (const { contacts, ...activity } of data) {
      const id = activity.contact_id
      const person = people.get(id)
      if (person) {
        person.activities.push(activity)
      } else {
        const name = [contacts?.first_name?.trim(), contacts?.last_name?.trim()].filter(Boolean).join(' ')
        const email = contacts?.email?.trim() || null
        people.set(id, {
          id, name: name || email || 'Unnamed contact', email: name ? email : null, activities: [activity],
        })
      }
    }
    offset += data.length
    if (!data.length || (count === null ? data.length < 500 : offset >= count)) break
  }
  return Array.from(people.values())
}
