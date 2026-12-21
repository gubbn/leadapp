import { formatShortDate } from './crm'
import { isValidEmail } from './marketingImportHelpers'

export type Recipient = { id: string; first_name: string | null; last_name: string | null; email: string }
export type Customer = { id: string; company_name: string; dnc: boolean | null }
export type MessageKind = 'welcome' | 'checklist'
type DeliveryStatus = 'pending' | 'sending' | 'accepted' | 'failed'
export type Onboarding = {
  existing_customer?: false
  company_id: string
  contact_id: string | null
  customer_email: string
  engineer_email: string
  target_date: string
  welcome: string
  jobs: string[]
  completed: number[]
  welcome_status: DeliveryStatus
  welcome_attempted_at: string | null
  checklist_status: DeliveryStatus
  checklist_attempted_at: string | null
}

export function onboardingComplete(plan: { existing_customer: boolean; jobs: string[] | null; completed: number[] } | null) {
  if (!plan) return false
  return plan.existing_customer || (!!plan.jobs?.length && plan.completed.length === plan.jobs.length)
}

export const initialJobs = [
  'Review the agreed services, sites and support hours.',
  'Book the kick-off call and confirm key contacts and change windows.',
  'Arrange a secure handover with the previous IT provider.',
  'Inventory users, devices, networks, licences and critical services.',
  'Verify authorised admin access, recovery contacts and multi-factor authentication.',
  'Set up the agreed endpoint protection, monitoring and patch policies.',
  'Check backup coverage and test a restore where agreed.',
  'Update service desk records and test a support request with the customer.',
  'Share support instructions and confirm handover with the customer.',
]

export const initialWelcome = `Welcome to Fixing IT. Here’s how we’ll get your team set up for support.

1. Kick-off call
We’ll get in touch to agree a start date, confirm who we should work with and discuss any times when changes would disrupt your team.

2. Review and setup
Our engineers will review your systems with you and arrange access securely. We’ll agree any work that could interrupt service with you in advance.

3. Handover
We’ll check everything with you, show your team how to get help and confirm when support is live.

To get started, please reply with a good time for a call and the name of your main IT contact. Please don’t send passwords or access codes by email.

Best wishes,
The Fixing IT team`

export const welcomeSubject = 'Welcome to Fixing IT – what to expect'

export function greeting(contact?: Recipient) {
  return contact?.first_name?.trim() ? `Hi ${contact.first_name.trim()},` : 'Hello,'
}

export function validMailbox(address: string) {
  return address.length <= 254 && isValidEmail(address) && !/[\s,;<>:"()[\]\\]/.test(address)
}

export function validJobs(jobs: string[]) {
  return jobs.length > 0 && jobs.length <= 40 &&
    jobs.every(job => job.trim() && job.length <= 240 && !/[\r\n]/.test(job))
}

export function validTarget(value: string, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < today) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function deliveryState(plan: Onboarding, kind: MessageKind, now: number) {
  const status = plan[`${kind}_status`]
  const attempted = plan[`${kind}_attempted_at`]
  // Leave ample time for the bounded Graph call and final database write.
  return status === 'sending' && attempted && now - Date.parse(attempted) >= 120_000 ? 'failed' : status
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function email(title: string, body: string) {
  return `<div style="max-width:600px;font:16px/1.55 Arial,sans-serif;color:#1c1f1e">
    <p style="font-weight:bold;color:#b92f1b">Fixing IT</p>
    <h1 style="font-size:24px">${escapeHtml(title)}</h1>${body}</div>`
}

// The customer template has no access to internal jobs, recipients or Compass links.
export function welcomeEmail(address: string, target: string, message: string) {
  return {
    to: address,
    subject: welcomeSubject,
    html: email('Your onboarding plan', `<p>Target completion date <strong>${formatShortDate(target)}</strong></p>
      <p>${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>`),
  }
}

export function checklistEmail(plan: Onboarding, company: string, origin: string) {
  const url = new URL('/onboarding', origin)
  url.searchParams.set('company', plan.company_id)
  const list = plan.jobs.map((job, index) =>
    `<li>${plan.completed.includes(index) ? '✓ ' : ''}${escapeHtml(job)}</li>`).join('')
  return {
    to: plan.engineer_email,
    subject: `Onboarding checklist – ${company.replace(/[\r\n]/g, ' ')}`,
    html: email(company, `<p>Customer contact <strong>${escapeHtml(plan.customer_email)}</strong><br>
      Target completion date <strong>${formatShortDate(plan.target_date)}</strong></p>
      <ol>${list}</ol><p><a href="${escapeHtml(url.href)}">Open the shared checklist in Compass</a> to tick off jobs.</p>`),
  }
}
