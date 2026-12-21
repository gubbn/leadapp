'use server'

import { uuid } from '@/lib/authPolicy'
import { isValidEmail } from '@/lib/marketingImportHelpers'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { getSettingsAccount } from '@/lib/userSettingsServer'

export type Target = { contact_id: string | null; company_id: string | null; email: string | null }
export type Decision = { eligible: boolean; optedOut: boolean }
type Recipient = { contact_id: string; company_id: string | null; email: string; contactable: boolean; opted_out: boolean }
const unavailable = 'Could not verify campaign preferences. Check the campaign opt-out setup before exporting.'

export async function campaignPreferences(targets: Target[]): Promise<{ results: Decision[]; error?: string }> {
  const account = await getSettingsAccount()
  const admin = createSupabaseAdminClient()
  if (!account || !admin || !Array.isArray(targets) || targets.length > 100) return { results: [], error: unavailable }
  const ids = Array.from(new Set(targets.map(t => uuid(t?.contact_id)).filter(Boolean)))
  const visible = new Map<string, Recipient>()
  if (ids.length) {
    const allowed = await account.supabase.from('contacts').select('id,company_id').in('id', ids)
    if (allowed.error) return { results: [], error: unavailable }
    const contacts = new Map(allowed.data.map(row => [row.id, row.company_id]))
    if (contacts.size) {
      const result = await admin.from('campaign_recipient_preferences').select('*').in('contact_id', [...contacts.keys()]).returns<Recipient[]>()
      if (result.error) return { results: [], error: unavailable }
      for (const row of result.data) if (contacts.get(row.contact_id) === row.company_id) visible.set(row.contact_id, row)
    }
  }
  const results = targets.map(t => {
    const row = visible.get(uuid(t?.contact_id))
    const eligible = Boolean(row && row.company_id && row.company_id === t.company_id && row.contactable && !row.opted_out &&
      row.email && isValidEmail(row.email) && typeof t.email === 'string' && row.email === t.email.trim().toLowerCase())
    return { eligible, optedOut: Boolean(row?.opted_out) }
  })
  return { results }
}

export async function recordStaffOptOut(contactId: string, email: string, campaignId?: string) {
  const account = await getSettingsAccount()
  const admin = createSupabaseAdminClient()
  if (!account || !admin || !uuid(contactId) || typeof email !== 'string' || !email.trim() ||
    (campaignId !== undefined && !uuid(campaignId))) return unavailable
  const { data } = await account.supabase.from('contacts').select('id,email').eq('id', contactId).maybeSingle()
  if (!data || data.email?.trim().toLowerCase() !== email.trim().toLowerCase()) return 'Contact address changed. Check the sender and refresh.'
  if (campaignId) {
    const member = await account.supabase.from('campaign_companies').select('id')
      .eq('campaign_id', campaignId).eq('contact_id', contactId).limit(1).maybeSingle()
    if (!member.data) return 'Check the original campaign before recording this request.'
  }
  const result = await admin.rpc('record_campaign_opt_out', {
    p_contact: contactId, p_email: email, p_actor: account.user.id, p_campaign: campaignId ?? null,
  })
  return result.error || result.data !== true ? 'Could not save the opt-out. Check the original address and database setup.' : ''
}
