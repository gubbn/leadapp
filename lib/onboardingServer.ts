import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { customerCompanyFilter } from './companyTags'
import { getM365ConfigStatus, sendM365Mail } from './m365Graph'
import { checklistEmail, deliveryState, validJobs, validMailbox, welcomeEmail,
  type Customer, type MessageKind, type Onboarding, type Recipient } from './onboarding'
import { createSupabaseAdminClient } from './supabaseAdmin'

export function mailSetup() {
  const missing: string[] = []
  if (!getM365ConfigStatus().ready) missing.push('Microsoft 365 sending')
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) missing.push('SUPABASE_SERVICE_ROLE_KEY')
  let origin = ''
  try {
    const url = new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_APP_URL || '')
    if (url.protocol === 'https:' || (process.env.NODE_ENV === 'development' &&
      url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) origin = url.origin
  } catch { /* Report an invalid URL with the other settings. */ }
  if (!origin) missing.push('NEXT_PUBLIC_APP_URL')
  const defaultInbox = process.env.VERCEL_ENV === 'production' && origin === 'https://compass.fixingit.tech'
    ? 'help@fixingit.tech' : ''
  const engineers = [...new Set((process.env.ONBOARDING_ENGINEERS ?? defaultInbox).toLowerCase()
    .split(',').map(value => value.trim()).filter(validMailbox))]
  if (!engineers.length) missing.push('ONBOARDING_ENGINEERS')
  return { engineers, missing, origin }
}

type CustomerContacts = Customer & { contacts: (Recipient & { is_active: boolean; dnc: boolean | null })[] }

export async function loadCustomer(db: SupabaseClient, id: string) {
  const { data, error } = await db.from('companies')
    .select('id,company_name,dnc,contacts(id,first_name,last_name,email,is_active,dnc)')
    .or(customerCompanyFilter).eq('id', id).maybeSingle<CustomerContacts>()
  if (error || !data) return null
  const contacts = data.dnc ? [] : data.contacts
    .filter(c => c.is_active && !c.dnc && c.email && validMailbox(c.email.trim()))
    .map(({ id, first_name, last_name, email }) => ({ id, first_name, last_name, email: email.trim().toLowerCase() }))
  return { ...data, contacts }
}

export async function deliver(plan: Onboarding, company: string, kind: MessageKind) {
  const setup = mailSetup()
  const admin = createSupabaseAdminClient()
  if (setup.missing.length || !admin || !setup.engineers.includes(plan.engineer_email) ||
      !validMailbox(plan.customer_email) || plan.customer_email === plan.engineer_email || !validJobs(plan.jobs)) {
    return 'Check the email settings and recipients before sending.'
  }
  const state = deliveryState(plan, kind, Date.now())
  if (state === 'sending' || state === 'accepted') return 'This email has already been submitted.'
  const message = kind === 'welcome'
    ? welcomeEmail(plan.customer_email, plan.target_date, plan.welcome)
    : checklistEmail(plan, company, setup.origin)

  // Compare both status and attempt to prevent double-clicks and stale retries.
  const status = `${kind}_status` as const
  const attempted = `${kind}_attempted_at` as const
  const now = new Date().toISOString()
  const claim = admin.from('customer_onboarding').update({ [status]: 'sending', [attempted]: now })
    .eq('company_id', plan.company_id).eq(status, plan[status])
  const { data } = await (plan[attempted] ? claim.eq(attempted, plan[attempted]) : claim.is(attempted, null))
    .select('company_id').maybeSingle()
  if (!data) return 'Could not reserve this email. Check the current delivery status.'

  let accepted = false
  try {
    const result = await sendM365Mail({ ...message, signal: AbortSignal.timeout(15_000) })
    accepted = result.accepted
  } catch {
    // A timeout can occur after the provider accepts mail. Never retry automatically.
  }
  const recorded = await admin.from('customer_onboarding')
    .update({ [status]: accepted ? 'accepted' : 'failed' })
    .eq('company_id', plan.company_id).eq(status, 'sending').eq(attempted, now)
    .select('company_id').maybeSingle()
  return recorded.data ? '' : 'Could not record the email result. Check Sent Items before trying again.'
}
