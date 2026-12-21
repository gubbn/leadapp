'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { CalendarDays, CheckCircle2, ClipboardList, Mail, Plus, Send, Trash2 } from 'lucide-react'
import { formatShortDate } from '@/lib/crm'
import { greeting, initialJobs, initialWelcome, validJobs, welcomeSubject,
  type MessageKind, type Onboarding, type Recipient } from '@/lib/onboarding'
import { sendOutstanding, setExistingCustomerComplete, setJob, startOnboarding } from './actions'

type Props = {
  company: string
  contacts: Recipient[]
  blocked: boolean
  engineers: string[]
  today: string
  plan: Onboarding | null
  states: Record<MessageKind, Onboarding['welcome_status']> | null
  canSend: boolean
}

const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50'

export function ExistingCustomer({ company, manualAt }: { company: string; manualAt?: string }) {
  const [busy, transition] = useTransition()
  const [error, setError] = useState('')
  function change() {
    if (busy || !window.confirm(manualAt
      ? 'Return this customer to To start? No emails will be sent.'
      : 'Mark onboarding complete for this customer? This skips the checklist and sends no emails.')) return
    transition(async () => {
      try { setError(await setExistingCustomerComplete(company, !manualAt)) }
      catch { setError('Refresh to check whether the status changed.') }
    })
  }
  return <div className="m-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 sm:m-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="flex items-center gap-2 font-bold"><CheckCircle2 size={18} />
          {manualAt ? 'Onboarding complete' : 'Already onboarded?'}</h3>
        <p className="mt-1 text-sm">{manualAt ? 'Recorded manually on ' + formatShortDate(manualAt.slice(0, 10)) + '. No emails sent.'
          : 'Skip setup for an existing customer without sending any emails.'}</p>
      </div>
      <button type="button" disabled={busy} onClick={change}
        className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-bold hover:bg-emerald-100 disabled:opacity-50">
        {busy ? 'Saving…' : manualAt ? 'Undo completion' : 'Mark onboarding complete'}
      </button>
    </div>
    {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
  </div>
}

export default function Workspace(props: Props) {
  const [error, setError] = useState('')
  const [busy, transition] = useTransition()
  const { plan, states, canSend } = props
  function run(action: () => Promise<string>) {
    setError('')
    transition(async () => {
      try { setError(await action()) }
      catch { setError('Connection interrupted. Refresh and check progress and email status before trying again.') }
    })
  }

  if (!plan || !states) {
    return <Setup {...props} busy={busy} error={error} start={form => run(() => startOnboarding(form))} />
  }
  const count = plan.completed.length
  const complete = count === plan.jobs.length
  return (
    <div className="space-y-6 p-5 sm:p-7" aria-busy={busy}>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['welcome', 'checklist'] as const).map(kind => {
          const state = states[kind]
          const retry = state === 'failed'
          const address = kind === 'welcome' ? plan.customer_email : plan.engineer_email
          return (
            <div key={kind} className="min-w-0 rounded-xl border border-stone-200 p-4 text-sm">
              <p className="flex items-center gap-2 font-bold text-stone-950">
                <Mail size={16} /> {kind === 'welcome' ? 'Customer welcome' : 'Engineer checklist'}
              </p>
              <p className="my-1 break-words text-stone-600">{address}</p>
              {state === 'accepted' ? (
                <p className="flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 size={14} /> Accepted by Microsoft 365</p>
              ) : state === 'sending' ? (
                <p className="text-xs text-amber-800">Sending. Refresh in two minutes to check the result.</p>
              ) : (
                <div className="text-xs">
                  <p className="text-amber-800">{retry ? 'Delivery unconfirmed. Check Sent Items before retrying.' : 'Not sent yet.'}</p>
                  <button className="mt-2 font-bold text-red-700 underline disabled:opacity-50" disabled={busy || !canSend}
                    onClick={() => {
                      if (retry && !window.confirm(`Check Sent Items first. Send another email to ${address}?`)) return
                      run(() => sendOutstanding(plan.company_id, kind, plan[`${kind}_attempted_at`]))
                    }}>{retry ? 'Retry email' : 'Send email'}</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-black text-stone-950">Engineering checklist</h3>
          <p className={`flex items-center gap-1.5 text-sm font-semibold ${!complete && plan.target_date < props.today ? 'text-red-700' : 'text-stone-600'}`}>
            <CalendarDays size={16} /> Target {formatShortDate(plan.target_date)}
          </p>
        </div>
        <p role="status" className="mt-3 text-sm font-bold text-emerald-700">{complete ? 'All jobs complete' : `${count} of ${plan.jobs.length} jobs complete`}</p>
        <div className="mt-2 mb-3 h-2 overflow-hidden rounded-full bg-stone-100">
          <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${100 * count / plan.jobs.length}%` }} />
        </div>
        {plan.jobs.map((job, index) => {
          const done = plan.completed.includes(index)
          return (
            <label key={index} className="flex cursor-pointer items-start gap-3 border-b border-stone-100 py-4 text-sm hover:bg-stone-50">
              <input type="checkbox" className="size-5 shrink-0 accent-emerald-700" checked={done} disabled={busy}
                onChange={() => run(() => setJob(plan.company_id, index, !done))} />
              <span className={done ? 'min-w-0 break-words text-stone-500 line-through' : 'min-w-0 break-words font-medium text-stone-900'}>{job}</span>
            </label>
          )
        })}
      </div>
      <details className="rounded-xl bg-stone-50 p-4 text-sm">
        <summary className="font-bold text-stone-800">View welcome email</summary>
        <p className="mt-4 font-semibold">{welcomeSubject}</p>
        <p className="mt-2">Target completion date {formatShortDate(plan.target_date)}</p>
        <p className="mt-3 break-words whitespace-pre-wrap leading-6 text-stone-700">{plan.welcome}</p>
      </details>
    </div>
  )
}

function Setup({ company, contacts, blocked, engineers, today, canSend, start, busy, error }: Props & {
  start: (form: FormData) => void; busy: boolean; error: string
}) {
  const [contactId, setContactId] = useState(contacts.length === 1 ? contacts[0].id : '')
  const [target, setTarget] = useState('')
  const [message, setMessage] = useState(initialWelcome)
  const [jobs, setJobs] = useState(initialJobs)
  const [tab, setTab] = useState<MessageKind>('welcome')
  const contact = contacts.find(c => c.id === contactId)
  const warning = blocked ? 'This company is marked Do not contact.'
    : !contacts.length ? 'Add an active contact with a valid email address and permission to contact them on the company record.'
    : !message.trim() ? 'Write a welcome email before starting.'
    : !validJobs(jobs) ? 'Fill in or remove blank jobs and keep at least one job.' : ''

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !canSend || warning || !contact) return
    const form = new FormData(event.currentTarget)
    form.set('company', company)
    form.set('email', contact.email)
    form.set('message', message)
    jobs.forEach(job => form.append('job', job))
    start(form)
  }

  return (
    <form onSubmit={submit} aria-busy={busy}>
      <fieldset className="min-w-0 p-5 sm:p-7" disabled={busy}>
        <div className="grid gap-4 text-sm font-semibold text-stone-800 md:grid-cols-2 xl:grid-cols-[1fr_1fr_11rem]">
          <label className="min-w-0">Customer contact
            <select className="form-input mt-1.5" name="contact" required value={contactId} onChange={e => setContactId(e.target.value)}>
              <option value="">{contacts.length ? 'Select a contact' : 'No eligible contacts'}</option>
              {contacts.map(c => <option key={c.id} value={c.id}>{[c.first_name, c.last_name, c.email].filter(Boolean).join(' ')}</option>)}
            </select>
            {contact && <span className="mt-1 block break-words text-xs font-normal text-stone-600">{contact.email}</span>}
          </label>
          <label className="min-w-0">Engineering inbox
            <select className="form-input mt-1.5" name="engineer" required defaultValue={engineers.length === 1 ? engineers[0] : ''}>
              <option value="">{engineers.length ? 'Select an inbox' : 'No inbox configured'}</option>
              {engineers.map(address => <option key={address}>{address}</option>)}
            </select>
          </label>
          <label className="min-w-0">Target completion
            <input type="date" name="target" min={today} required className="form-input mt-1.5" value={target} onChange={e => setTarget(e.target.value)} />
          </label>
        </div>
        {warning && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">{warning}</p>}
        <div className="mt-6 flex gap-5 border-b border-stone-200">
          {(['welcome', 'checklist'] as const).map(kind => (
            <button type="button" key={kind} aria-pressed={tab === kind} onClick={() => setTab(kind)}
              className={`flex items-center gap-1.5 border-b-2 pb-3 text-left text-sm font-bold ${tab === kind ? 'border-red-600 text-red-700' : 'border-transparent text-stone-600 hover:text-stone-900'}`}>
              {kind === 'welcome' ? <><Mail size={17} className="shrink-0" /> Welcome email</>
                : <><ClipboardList size={17} className="shrink-0" /> Engineer checklist ({jobs.length})</>}
            </button>
          ))}
        </div>
        {tab === 'welcome' ? (
          <div className="mt-5 text-sm">
            <p className="font-bold text-stone-950">{welcomeSubject}</p>
            <p className="mt-1 text-stone-600">Target completion date <strong>{target ? formatShortDate(target) : 'Choose a date above'}</strong></p>
            <p className="mt-4 text-stone-800">{greeting(contact)}</p>
            <textarea aria-label="Welcome email message" maxLength={4500} rows={14} className="form-input mt-2 resize-y leading-6"
              value={message} onChange={e => setMessage(e.target.value)} />
          </div>
        ) : (
          <div className="mt-5">
            <p className="mb-4 text-sm leading-6 text-stone-600">Only your engineers receive these jobs and a link to the shared checklist. Leave out passwords and access codes.</p>
            <ol className="space-y-2">
              {jobs.map((job, index) => (
                <li className="flex items-center gap-2" key={index}>
                  <span className="w-5 text-right text-xs font-bold text-stone-500">{index + 1}</span>
                  <input aria-label={`Job ${index + 1}`} maxLength={240} className="form-input min-w-0" value={job}
                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
                    placeholder="Enter a job" onChange={e => setJobs(jobs.map((value, i) => i === index ? e.target.value : value))} />
                  <button type="button" className="rounded-lg p-2 text-stone-500 hover:bg-red-50 hover:text-red-700" aria-label={`Remove job ${index + 1}`}
                    onClick={() => setJobs(jobs.filter((_, i) => i !== index))}><Trash2 size={17} /></button>
                </li>
              ))}
            </ol>
            <button type="button" disabled={jobs.length >= 40} onClick={() => setJobs([...jobs, ''])}
              className="mt-3 flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">
              <Plus size={17} /> Add job
            </button>
          </div>
        )}
      </fieldset>
      <footer className="border-t border-stone-200 p-5 sm:px-7">
        {error && <p role="alert" className="mb-3 text-sm font-bold text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-sm text-sm leading-5 text-stone-600">Starting saves the checklist and sends two separate emails immediately.</p>
          <button type="submit" disabled={busy || !canSend || !!warning} className={primary}>
            <Send size={16} /> {busy ? 'Starting onboarding…' : 'Start onboarding'}
          </button>
        </div>
      </footer>
    </form>
  )
}
