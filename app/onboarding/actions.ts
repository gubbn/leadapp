'use server'

import { revalidatePath } from 'next/cache'
import { uuid } from '@/lib/authPolicy'
import { greeting, validJobs, validTarget, type MessageKind, type Onboarding } from '@/lib/onboarding'
import { deliver, loadCustomer, mailSetup } from '@/lib/onboardingServer'
import { getSettingsAccount } from '@/lib/userSettingsServer'
import { warrantyToday } from '@/lib/warrantyImportHelpers'

const sessionError = 'Your session has expired. Sign in to Compass again.'
const contactError = 'Check the customer and contact in Compass. Their email or contact permissions may have changed.'

export async function startOnboarding(form: FormData) {
  const account = await getSettingsAccount()
  if (!account) return sessionError
  const companyId = uuid(form.get('company'))
  const contactId = uuid(form.get('contact'))
  const engineer = String(form.get('engineer') ?? '')
  const target = String(form.get('target') ?? '')
  const message = String(form.get('message') ?? '').trim()
  const jobs = form.getAll('job').map(value => String(value).trim())
  const setup = mailSetup()
  if (!companyId || !contactId) return contactError
  if (setup.missing.length || !setup.engineers.includes(engineer)) return 'Check the engineering inbox and email setup.'
  if (!validTarget(target, warrantyToday())) return 'Choose a target date of today or later.'
  if (!validJobs(jobs)) return 'Enter between 1 and 40 jobs, up to 240 characters each.'
  if (!message || message.length > 4500) return 'Enter a welcome message of up to 4,500 characters.'

  const customer = await loadCustomer(account.supabase, companyId)
  const contact = customer?.contacts.find(c => c.id === contactId)
  if (!customer || !contact || contact.email !== form.get('email')) return contactError
  if (contact.email === engineer) return 'Select different customer and engineering inboxes.'

  const { data, error } = await account.supabase.from('customer_onboarding').insert({
    company_id: companyId, contact_id: contactId, customer_email: contact.email, engineer_email: engineer,
    target_date: target, welcome: `${greeting(contact)}\n\n${message}`, jobs,
  }).select().single<Onboarding>()
  if (error) {
    if (error.code === '23505') {
      revalidatePath('/onboarding')
      return 'Onboarding already exists for this customer. No new emails were sent.'
    }
    return 'Could not save the checklist. Check your connection and the onboarding database setup.'
  }
  const welcome = await deliver(data, customer.company_name, 'welcome')
  const checklist = await deliver(data, customer.company_name, 'checklist')
  revalidatePath('/onboarding')
  return welcome || checklist
}

export async function sendOutstanding(companyId: string, kind: MessageKind, previousAttempt: string | null) {
  const account = await getSettingsAccount()
  if (!account) return sessionError
  if (!uuid(companyId) || (kind !== 'welcome' && kind !== 'checklist')) return 'Unknown email.'

  const [customer, { data: plan }] = await Promise.all([
    loadCustomer(account.supabase, companyId),
    account.supabase.from('customer_onboarding').select().eq('company_id', companyId).maybeSingle<Onboarding>(),
  ])
  if (!customer || !plan) return 'This checklist is unavailable.'
  if (plan[`${kind}_attempted_at`] !== previousAttempt) return 'Delivery status changed. Refresh and check Sent Items.'
  if (kind === 'welcome' && !customer.contacts.some(c => c.id === plan.contact_id && c.email === plan.customer_email)) {
    return contactError
  }
  const result = await deliver(plan, customer.company_name, kind)
  revalidatePath('/onboarding')
  return result
}

export async function setJob(companyId: string, index: number, done: boolean) {
  const account = await getSettingsAccount()
  if (!account) return sessionError
  if (!uuid(companyId) || !Number.isInteger(index) || typeof done !== 'boolean') return 'Invalid job.'
  const { data, error } = await account.supabase.rpc('set_onboarding_job', {
    p_company: companyId, p_index: index, p_done: done,
  })
  if (error || !data) return 'Could not update the checklist. Refresh and try again.'
  revalidatePath('/onboarding')
  return ''
}
