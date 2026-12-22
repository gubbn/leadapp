'use client'

import Link from 'next/link'
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  ListChecks,
  MessageSquareText,
  Plus,
  Radar,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { formatCurrency, formatShortDate, normalizeDealStage, stageFor } from '@/lib/crm'
import { quoteToday } from '@/lib/quoteActions'
import { buildTodayActions, companyName, loadTodayQueue, type Company, type Contact, type Deal, type NextAction, type Quote, type Task } from '@/lib/todayActions'
import { NO_WARRANTY_CUSTOMER, WARRANTY_STATUS_LABELS, warrantyToday, warrantyWeekEnd, type WarrantyStatus } from '@/lib/warrantyImportHelpers'
import UpcomingMaintenanceSection from './UpcomingMaintenanceSection'
import { todayProductExpiries } from './customers/expiryActions'

type Activity = {
  id: string
  activity_type: string
  summary: string
  outcome: string | null
  occurred_at: string
  companies: Company | Company[] | null
}
type WeeklyWarranty = {
  id: string
  customer_name: string | null
  product_name: string
  expiry_date: string
  action_status: WarrantyStatus | null
}

const WARRANTY_STATUS_BADGE: Record<WarrantyStatus, string> = {
  not_started: 'bg-stone-100 text-stone-700',
  contacted: 'bg-sky-50 text-sky-800',
  renewed: 'bg-emerald-50 text-emerald-800',
  not_renewing: 'bg-rose-50 text-rose-800',
}
const londonDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const today = londonDate.format(new Date())
const daysUntilSunday = 7 - new Date(`${today}T12:00:00Z`).getUTCDay()
const endOfWeek = new Date(`${today}T12:00:00Z`)
endOfWeek.setUTCDate(endOfWeek.getUTCDate() + daysUntilSunday)
const endOfWeekDate = endOfWeek.toISOString().slice(0, 10)
const todayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/London',
}).format(new Date())
let completionAudioContext: AudioContext | undefined

export default function TodayWorkspace() {
  const [companies, setCompanies] = useState<Company[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [weeklyWarranties, setWeeklyWarranties] = useState<WeeklyWarranty[]>([])
  const [weeklyWarrantyCount, setWeeklyWarrantyCount] = useState(0)
  const [weeklyWarrantyError, setWeeklyWarrantyError] = useState(false)
  const [expiries, setExpiries] = useState<Awaited<ReturnType<typeof todayProductExpiries>>>(null)
  const [activities, setActivities] = useState<Activity[]>([])
  const [contactCount, setContactCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [showActivityForm, setShowActivityForm] = useState(false)
  const [showAllActions, setShowAllActions] = useState(false)
  const completingTasks = useRef(new Set<string>())
  const quoteDate = quoteToday()

  const loadWorkspace = useCallback(async () => {
    setLoading(true)
    setError('')
    const warrantyStart = warrantyToday()
    const [queue, activitiesResult, warrantiesResult, products] = await Promise.all([
      loadTodayQueue(supabase),
      supabase
        .from('crm_activities')
        .select('id,activity_type,summary,outcome,occurred_at,companies(id,company_name)')
        .order('occurred_at', { ascending: false })
        .limit(8),
      supabase
        .from('warranties')
        .select('id,customer_name,product_name,expiry_date,action_status', { count: 'exact' })
        .gte('expiry_date', warrantyStart)
        .lte('expiry_date', warrantyWeekEnd(warrantyStart))
        .order('expiry_date')
        .order('customer_name')
        .order('id')
        .limit(5),
      todayProductExpiries().catch(() => null),
    ])

    const firstError = queue.error || activitiesResult.error
    if (firstError) setError(firstError.message)
    setCompanies(queue.companies)
    setContactCount(queue.contacts.length)
    setContacts(queue.contacts)
    setQuotes(queue.quotes)
    setWeeklyWarranties(warrantiesResult.data ?? [])
    setWeeklyWarrantyCount(warrantiesResult.count ?? 0)
    setWeeklyWarrantyError(Boolean(warrantiesResult.error))
    setExpiries(products)
    setTasks(queue.tasks)
    setDeals(queue.deals)
    setActivities((activitiesResult.data ?? []) as Activity[])
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWorkspace()
  }, [loadWorkspace])

  const overdueTasks = useMemo(
    () => tasks.filter((task) => task.due_date && task.due_date < today),
    [tasks],
  )
  const dueToday = useMemo(
    () => tasks.filter((task) => !task.due_date || task.due_date <= today),
    [tasks],
  )
  const nextActions = useMemo(() => buildTodayActions({ companies, contacts, tasks, deals, quotes }, quoteDate),
    [companies, contacts, quoteDate, quotes, tasks, deals],
  )
  const activePipelineDeals = deals.filter((deal) => !['nurture', 'lost', 'won'].includes(normalizeDealStage(deal.stage)))
  const pipelineValue = activePipelineDeals.reduce((sum, deal) => sum + Number(deal.annual_value ?? 0), 0)
  const weightedValue = activePipelineDeals.reduce(
    (sum, deal) => sum + Number(deal.annual_value ?? 0) * (stageFor(deal.stage).probability / 100),
    0,
  )
  const researchQueueCount = companies.filter(
    (company) => company.prospecting_status === 'research',
  ).length
  const qualifiedProspectCount = companies.filter(
    (company) => company.prospecting_status === 'qualified',
  ).length

  async function completeTask(task: Task) {
    if (completingTasks.current.has(task.id)) return
    completingTasks.current.add(task.id)

    // Unlock browser audio during the click, before waiting for the save.
    const audioReady = prepareCompletionChime().catch(() => null)
    try {
      const { error: saveError } = await supabase
        .from('crm_tasks')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', task.id)
      if (saveError) {
        setError(saveError.message)
        return
      }

      void audioReady.then(playCompletionChime).catch(() => {})
      await loadWorkspace()
    } finally {
      completingTasks.current.delete(task.id)
    }
  }

  return (
    <>
      <section className="relative overflow-hidden bg-stone-950 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-80" aria-hidden="true">
          <div className="absolute -right-20 -top-40 h-[30rem] w-[30rem] rounded-full bg-red-600/15 blur-3xl" />
          <div className="absolute bottom-0 left-[35%] h-px w-[45%] bg-gradient-to-r from-transparent via-red-400/50 to-transparent" />
        </div>
        <div className="relative mx-auto max-w-[96rem] px-4 py-8 sm:px-6 lg:py-10">
          <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/8 px-3 py-1.5 text-stone-200">
                  <CalendarDays size={14} className="text-red-400" />
                  <time dateTime={today}>{todayLabel}</time>
                </span>
                <span className="inline-flex items-center gap-2 text-stone-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Workspace live
                </span>
              </div>
              <h1 className="mt-5 text-4xl font-black tracking-[-0.045em] text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.02]">
                Focus on what moves<br className="hidden sm:block" /> the relationship forward.
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-7 text-stone-400">
                Your priorities and latest conversations in one place.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button onClick={() => setShowTaskForm(true)} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-black text-white shadow-[0_10px_30px_rgba(221,63,39,0.24)] transition hover:-translate-y-0.5 hover:bg-red-500">
                <Plus size={17} strokeWidth={2.8} /> Add task
              </button>
              <button onClick={() => setShowActivityForm(true)} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 py-3 text-sm font-black text-white transition hover:bg-white/12">
                <MessageSquareText size={17} /> Log activity
              </button>
              <Link href="/sales" className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-black text-stone-200 transition hover:border-white/25 hover:bg-white/8 hover:text-white">
                Pipeline <ArrowRight size={16} />
              </Link>
            </div>
          </div>

          <div className="mt-9 grid overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045] sm:grid-cols-2 xl:grid-cols-5">
            <Metric icon={<Clock3 size={17} />} label="Due now" value={dueToday.length} urgent={dueToday.length > 0} />
            <Metric icon={<CircleAlert size={17} />} label="Overdue" value={overdueTasks.length} urgent={overdueTasks.length > 0} />
            <Metric icon={<BriefcaseBusiness size={17} />} label="Open pipeline" value={formatCurrency(pipelineValue)} />
            <Metric icon={<TrendingUp size={17} />} label="Weighted forecast" value={formatCurrency(weightedValue)} />
            <Metric icon={<Building2 size={17} />} label="CRM reach" value={`${companies.length} / ${contactCount}`} helper="companies / contacts" />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[96rem] px-4 py-7 sm:px-6 lg:py-9">
        {error ? <p role="alert" className="mb-5 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700"><CircleAlert size={18} />{error}</p> : null}
        {showTaskForm ? <TaskForm companies={companies} onClose={() => setShowTaskForm(false)} onSaved={loadWorkspace} /> : null}
        {showActivityForm ? <ActivityForm companies={companies} onClose={() => setShowActivityForm(false)} onSaved={loadWorkspace} /> : null}

        {loading ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-sm font-bold text-stone-500 shadow-[0_8px_30px_rgba(16,19,18,0.04)]">
            Loading today&apos;s work...
          </div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(22rem,0.8fr)]">
            <section id="tasks" className="scroll-mt-28 rounded-2xl border border-stone-200 bg-white shadow-[0_12px_40px_rgba(16,19,18,0.055)]">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-100 px-5 py-5 sm:px-6">
                <SectionTitle icon={<ListChecks size={18} />} eyebrow="Priority queue" title="Next actions" />
                <span className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-black text-stone-600">{nextActions.length} open</span>
              </div>
              <div className="px-5 sm:px-6">
                {nextActions.length ? (
                  <ol role="list" aria-label="Priority queue" className="divide-y divide-stone-100">
                    {(showAllActions ? nextActions : nextActions.slice(0, 10)).map((action, index) => (
                      <li key={action.id} className="group flex items-start gap-3 py-4">
                        <span aria-hidden="true" className="mt-1.5 min-w-5 shrink-0 text-right text-xs font-black tabular-nums text-stone-500">{index + 1}.</span>
                        {action.task ? (
                          <button onClick={() => void completeTask(action.task!)} title="Mark complete" aria-label={`Mark ${action.title} complete`} className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-stone-300 text-transparent transition hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600">
                            <Check size={13} strokeWidth={3} />
                          </button>
                        ) : (
                          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-stone-100 text-stone-500">
                            <ChevronRight size={14} strokeWidth={2.8} />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={action.href} className="text-sm font-black text-stone-900 transition group-hover:text-red-600">{action.title}</Link>
                            {action.task ? <Priority value={action.task.priority} /> : <ActionType value={action.kind} />}
                          </div>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-stone-500">
                            <span>{action.detail}</span>
                            <span className="text-stone-300">•</span>
                            <span className={dueDateTextTone(action.dueDate)}>{formatShortDate(action.dueDate)}</span>
                            {action.daysSinceLastAction !== undefined ? (
                              <span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold text-stone-600">
                                {action.daysSinceLastAction} {action.daysSinceLastAction === 1 ? 'day' : 'days'} since last action
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <Link href={action.href} aria-label={`Open ${action.title}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-stone-300 transition group-hover:bg-red-50 group-hover:text-red-600">
                          <ArrowRight size={15} />
                        </Link>
                      </li>
                    ))}
                  </ol>
                ) : <div className="py-6"><Empty text="Nothing is due. Add a next action to keep momentum visible." /></div>}
              </div>
              {nextActions.length > 10 ? (
                <button type="button" onClick={() => setShowAllActions((open) => !open)} aria-expanded={showAllActions} className="mx-5 mb-5 text-sm font-bold text-red-600 hover:underline sm:mx-6">
                  {showAllActions ? 'Show fewer next actions' : `Show all ${nextActions.length} next actions`}
                </button>
              ) : null}
            </section>

            <div className="grid gap-5">
              <Link href="/prospecting" className="group relative overflow-hidden rounded-2xl bg-red-600 p-5 text-white shadow-[0_12px_35px_rgba(221,63,39,0.2)] transition hover:-translate-y-0.5 hover:bg-red-500 sm:p-6">
                <Radar size={110} strokeWidth={0.7} className="absolute -bottom-7 -right-5 rotate-12 text-white/15 transition group-hover:rotate-6 group-hover:scale-105" />
                <div className="relative flex items-start justify-between gap-5">
                  <div>
                    <p className="text-[0.65rem] font-black uppercase tracking-[0.2em] text-red-100">Prospecting pulse</p>
                    <p className="mt-3 text-2xl font-black tracking-tight">{researchQueueCount} ready to research</p>
                    <p className="mt-2 text-sm leading-6 text-red-100">{qualifiedProspectCount} qualified and ready for a considered next step.</p>
                  </div>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-red-600"><ArrowRight size={17} /></span>
                </div>
              </Link>

              <WeeklyWarrantySection warranties={weeklyWarranties} count={weeklyWarrantyCount} loadError={weeklyWarrantyError} products={expiries} />
              <UpcomingMaintenanceSection />

            </div>

            <section className="rounded-2xl border border-stone-200 bg-white shadow-[0_12px_40px_rgba(16,19,18,0.05)] xl:col-span-2">
              <div className="flex items-center justify-between gap-4 border-b border-stone-100 px-5 py-5 sm:px-6">
                <SectionTitle icon={<Sparkles size={18} />} eyebrow="Relationship signal" title="Latest activity" />
                <span className="text-xs font-bold text-stone-400">Most recent first</span>
              </div>
              <div className="grid divide-y divide-stone-100 px-5 sm:grid-cols-2 sm:divide-x sm:divide-y-0 sm:px-6 lg:grid-cols-4">
                {activities.length ? activities.slice(0, 8).map((activity, index) => (
                  <article key={activity.id} className={`py-5 sm:px-5 ${index === 0 ? 'sm:pl-0' : ''}`}>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-stone-100 px-2 py-1 text-[0.62rem] font-black uppercase tracking-wide text-stone-600">{activity.activity_type.replace('_', ' ')}</span>
                      <span className="text-[0.65rem] font-bold text-stone-400">{new Date(activity.occurred_at).toLocaleDateString('en-GB')}</span>
                    </div>
                    <p className="mt-3 text-sm font-bold leading-5 text-stone-800">{activity.summary}</p>
                    <p className="mt-2 text-xs font-bold text-red-600">{companyName(activity.companies)}</p>
                  </article>
                )) : <div className="col-span-full py-5"><Empty text="No activity logged yet." /></div>}
              </div>
            </section>
          </div>
        )}
      </section>
    </>
  )
}

async function prepareCompletionChime() {
  const audio = (completionAudioContext ??= new AudioContext())
  if (audio.state !== 'running') await audio.resume()
  return audio
}

function playCompletionChime(audio: AudioContext | null) {
  if (audio?.state !== 'running') return

  const start = audio.currentTime
  const notes = [
    { frequency: 880, delay: 0, duration: 0.17, volume: 0.15 },
    { frequency: 1318.51, delay: 0.055, duration: 0.23, volume: 0.12 },
  ]

  for (const { frequency, delay, duration, volume } of notes) {
    const noteStart = start + delay
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.001, noteStart)
    gain.gain.exponentialRampToValueAtTime(volume, noteStart + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.001, noteStart + duration)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start(noteStart)
    oscillator.stop(noteStart + duration)
  }
}

function WeeklyWarrantySection({ warranties, count, loadError, products }: {
  warranties: WeeklyWarranty[]; count: number; loadError: boolean; products: Awaited<ReturnType<typeof todayProductExpiries>>
}) {
  return (
    <section aria-labelledby="weekly-warranty-heading" className="rounded-2xl border border-stone-200 bg-white shadow-[0_12px_40px_rgba(16,19,18,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-5 py-5">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-50 text-red-600"><ShieldCheck size={18} aria-hidden="true" /></span>
          <h2 id="weekly-warranty-heading" className="text-lg font-black tracking-tight text-stone-950">{products ? 'Expiring this week' : 'Warranties expiring this week'}</h2>
        </div>
        <Link href="/warranties?window=week" className="text-xs font-black text-red-600 hover:text-red-700">View warranties</Link>
      </div>
      <div className="px-5">
        {products && <h3 className="pt-4 text-xs font-black uppercase tracking-wide text-stone-500">Warranties</h3>}
        {loadError ? (
          <p className="py-5 text-sm text-red-700">Warranty expiries could not be loaded.</p>
        ) : warranties.length ? (
          <ul className="divide-y divide-stone-100">
            {warranties.map((warranty) => {
              const status = warranty.action_status
              return (
                <li key={warranty.id} className="flex items-start justify-between gap-4 py-4">
                  <div className="min-w-0 break-words">
                    <p className="text-sm font-black text-stone-900">{warranty.customer_name ?? NO_WARRANTY_CUSTOMER}</p>
                    <p className="mt-1 text-xs text-stone-600">{warranty.product_name}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <time dateTime={warranty.expiry_date} className="text-xs font-bold text-stone-700">{formatShortDate(warranty.expiry_date)}</time>
                    {status ? (
                      <span className={`rounded-full px-2 py-1 text-xs font-bold ${WARRANTY_STATUS_BADGE[status]}`}>
                        {WARRANTY_STATUS_LABELS[status]}
                      </span>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="py-5"><Empty text="No warranties expire this week." /></div>
        )}
      </div>
      {count > warranties.length ? (
        <p className="border-t border-stone-100 px-5 py-3 text-xs font-semibold text-stone-600">Showing {warranties.length} of {count} warranties</p>
      ) : null}
      {products && (products.internal === null || products.internal.length > 0) && (
        <div className="border-t border-stone-100 px-5 py-4">
          <h3 className="text-xs font-black uppercase tracking-wide text-stone-500">Internal companies · Admin</h3>
          {products.internal === null ? <p className="mt-3 text-sm text-red-700">Could not load internal expiry dates.</p> :
            <ul className="mt-1 max-h-72 divide-y divide-stone-100 overflow-auto">
              {products.internal.map(item => <li key={item.id}>
                <Link href={'/companies/' + item.company_id + '#internal-' + item.id}
                  className="flex items-start justify-between gap-3 py-3 hover:text-red-700">
                  <span className="min-w-0 wrap-anywhere text-sm font-black">{item.companies.company_name}
                    <span className="mt-1 block text-xs font-normal text-stone-600">{item.kind} · {item.name}</span>
                  </span>
                  <time className="shrink-0 text-xs font-bold text-stone-700" dateTime={item.expiry_date}>{formatShortDate(item.expiry_date)}</time>
                </Link>
              </li>)}
            </ul>}
        </div>
      )}
      {products && <div className="border-t border-stone-100 px-5 py-4">
        <h3 className="text-xs font-black uppercase tracking-wide text-stone-500">Products &amp; subscriptions · Admin</h3>
        {products.rows === null ? <p className="mt-3 text-sm text-red-700">Could not load product end dates.</p>
          : !products.rows.length ? <p className="mt-3 text-sm text-stone-600">No products or subscriptions expire this week.</p>
          : <ul className="mt-1 max-h-72 divide-y divide-stone-100 overflow-auto">
            {products.rows.map(item => <li key={item.id}>
              <Link href={'/companies/' + item.company_id + '?item=' + item.id + '#revenue'} className="flex items-start justify-between gap-3 py-3 hover:text-red-700">
                <span className="min-w-0 wrap-anywhere text-sm font-black">{item.customer_name}
                  <span className="mt-1 block text-xs font-normal text-stone-600">{item.product_name}</span>
                </span>
                <time className="shrink-0 text-xs font-bold text-stone-700" dateTime={item.expiry_date}>{formatShortDate(item.expiry_date)}</time>
              </Link>
            </li>)}
          </ul>}
      </div>}
    </section>
  )
}

function TaskForm({ companies, onClose, onSaved }: { companies: Company[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    const { error: saveError } = await supabase.from('crm_tasks').insert({
      title: String(form.get('title') || '').trim(),
      due_date: String(form.get('due_date') || '') || null,
      priority: String(form.get('priority') || 'normal'),
      company_id: String(form.get('company_id') || '') || null,
    })
    if (saveError) { setError(saveError.message); setSaving(false); return }
    await onSaved(); onClose()
  }
  return <InlineForm title="Add a next action" onClose={onClose}><form onSubmit={submit} className="grid gap-4 md:grid-cols-4"><input required name="title" className="form-input md:col-span-2" placeholder="What needs to happen?" /><input name="due_date" type="date" className="form-input" /><select name="priority" className="form-input"><option value="normal">Normal priority</option><option value="high">High priority</option><option value="urgent">Urgent</option><option value="low">Low priority</option></select><select name="company_id" className="form-input md:col-span-2"><option value="">No company</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.company_name}</option>)}</select><div className="flex gap-3 md:col-span-2 md:justify-end">{error ? <p className="mr-auto text-xs font-bold text-red-600">{error}</p> : null}<button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-bold text-stone-500">Cancel</button><button disabled={saving} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white">{saving ? 'Saving...' : 'Add task'}</button></div></form></InlineForm>
}

function ActivityForm({ companies, onClose, onSaved }: { companies: Company[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    const { error: saveError } = await supabase.from('crm_activities').insert({
      activity_type: String(form.get('activity_type') || 'note'),
      summary: String(form.get('summary') || '').trim(),
      company_id: String(form.get('company_id') || '') || null,
    })
    if (saveError) { setError(saveError.message); setSaving(false); return }
    await onSaved(); onClose()
  }
  return <InlineForm title="Log relationship activity" onClose={onClose}><form onSubmit={submit} className="grid gap-4 md:grid-cols-4"><select required name="company_id" className="form-input"><option value="">Choose company</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.company_name}</option>)}</select><select name="activity_type" className="form-input"><option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="meeting">Meeting</option><option value="health_check">Health check</option><option value="proposal">Proposal</option></select><input required name="summary" className="form-input md:col-span-2" placeholder="What happened and what matters next?" /><div className="flex gap-3 md:col-span-4 md:justify-end">{error ? <p className="mr-auto text-xs font-bold text-red-600">{error}</p> : null}<button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-bold text-stone-500">Cancel</button><button disabled={saving} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white">{saving ? 'Saving...' : 'Log activity'}</button></div></form></InlineForm>
}

function InlineForm({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <section className="mb-6 rounded-2xl border border-red-200 bg-white p-5 shadow-[0_18px_50px_rgba(16,19,18,0.09)]"><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-black tracking-tight text-stone-950">{title}</h2><button type="button" onClick={onClose} className="text-sm font-bold text-stone-500 hover:text-stone-950">Close</button></div>{children}</section>
}
function Metric({ icon, label, value, helper, urgent = false }: { icon: React.ReactNode; label: string; value: string | number; helper?: string; urgent?: boolean }) {
  return <div className="border-b border-white/10 p-4 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0 lg:p-5"><div className={`flex items-center gap-2 text-xs font-bold ${urgent ? 'text-red-300' : 'text-stone-400'}`}><span className={urgent ? 'text-red-400' : 'text-stone-500'}>{icon}</span>{label}</div><p className={`mt-3 text-2xl font-black tracking-tight lg:text-3xl ${urgent ? 'text-red-300' : 'text-white'}`}>{value}</p>{helper ? <p className="mt-1 text-[0.65rem] font-bold text-stone-500">{helper}</p> : null}</div>
}
function SectionTitle({ icon, eyebrow, title }: { icon: React.ReactNode; eyebrow: string; title: string }) { return <div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-red-50 text-red-600">{icon}</span><div><p className="text-[0.62rem] font-black uppercase tracking-[0.18em] text-stone-400">{eyebrow}</p><h2 className="mt-0.5 text-lg font-black tracking-tight text-stone-950">{title}</h2></div></div> }
function Priority({ value }: { value: string }) { return <span className={`rounded-full px-2 py-1 text-[10px] font-black uppercase ${value === 'urgent' ? 'bg-red-100 text-red-700' : value === 'high' ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-500'}`}>{value}</span> }
function ActionType({ value }: { value: NextAction['kind'] }) { return <span className="rounded-full bg-white/70 px-2 py-1 text-[10px] font-black uppercase text-stone-600">{value}</span> }
function Empty({ text }: { text: string }) { return <p className="rounded-xl border border-dashed border-stone-300 bg-stone-50/60 p-5 text-sm leading-6 text-stone-500">{text}</p> }
function dueDateTextTone(date: string | null) {
  if (!date) return 'font-bold text-stone-400'
  if (date < today) return 'font-black text-red-600'
  if (date === today) return 'font-black text-emerald-700'
  if (date <= endOfWeekDate) return 'font-black text-violet-700'
  return 'font-bold text-stone-500'
}
