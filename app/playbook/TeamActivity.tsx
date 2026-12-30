import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import type { MonthOutreach } from '@/lib/teamContacts'
import PeopleContacted, { ContactDetails } from './PeopleContacted'
import { monthlyTargets, teamFields, teamMetrics, type Metrics } from './strategy'
import type { StrategyPeriod } from './StrategyPeriod'

type Props = {
  period: StrategyPeriod
  metrics: Metrics
  disabled: boolean
  status: string
  onChange: (key: string, value: number | '') => void
  onSave: () => void
}

export default function TeamActivity(props: Props) {
  const key = props.period.month.key
  return key < '2026-12' ? null : <MonthlyActivity key={key} {...props} />
}

function MonthlyActivity({ period, metrics, disabled, status, onChange, onSave }: Props) {
  const { month, counts, leadStatus } = period
  const [selected, setSelected] = useState<keyof MonthOutreach | null>(null)
  const panelId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const targets = monthlyTargets(month.key, metrics)
  const outreach = period.outreach[month.key]
  const totals = teamMetrics(metrics, outreach)
  const previous = [
    ['Ben · first contacts', metrics.benContacts],
    ['Ben · follow-ups', metrics.benFollowUps],
    ['Maya · conversations', metrics.mayaConversations],
  ].filter(([, value]) => typeof value === 'number')
  const benCount = counts[month.key] ?? (leadStatus === 'loading' ? '…' : '—')

  function outreachButton(key: keyof MonthOutreach, label: string) {
    const active = selected === key && !!outreach
    const count = outreach?.[key] ?? (outreach === null && period.loadingContacts ? '…' : '—')
    return (
      <button type="button" disabled={!outreach} ref={active ? trigger : null}
        aria-expanded={active} aria-controls={panelId} aria-label={`Ben · ${label} · ${count} in ${month.label}`}
        onClick={() => setSelected(active ? null : key)}
        onKeyDown={event => { if (active && event.key === 'Escape') setSelected(null) }}
        className="group flex flex-wrap items-center justify-end gap-1 rounded-xl bg-emerald-50 px-1 py-2 font-black text-emerald-800 tabular-nums enabled:hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-700 aria-expanded:bg-emerald-900 aria-expanded:text-white aria-expanded:enabled:hover:bg-emerald-800 sm:gap-2 sm:px-2">
        <span className="hidden text-[10px] uppercase sm:inline">Live CRM</span>
        <span className="underline-offset-2 group-enabled:underline">{count}</span>
        {outreach && <ChevronDown aria-hidden="true" className="size-4 group-aria-expanded:rotate-180" />}
      </button>
    )
  }

  function input(key: string, label: string, placeholder = '—', max?: number) {
    return (
      <input type="number" min="0" step="1" max={max} inputMode="numeric" aria-label={label}
        value={metrics[key] ?? ''} placeholder={placeholder} disabled={disabled}
        className="form-input min-w-0 px-1 py-1.5 text-right font-bold tabular-nums sm:px-2"
        onChange={event => {
          const value = event.target.valueAsNumber
          if (event.target.value === '') onChange(key, '')
          else if (Number.isSafeInteger(value) && value >= 0 && (max === undefined || value <= max)) onChange(key, value)
        }} />
    )
  }

  function field(key: string, label: string, target?: number) {
    return (
      <label className="flex items-center gap-2">
        <span className="flex-1">{label}</span>
        <span className="w-20">{input(key, label)}</span>
        <span className="w-12 text-right text-stone-500">{target !== undefined && `/ ${target}`}</span>
      </label>
    )
  }

  return (
    <section className="mb-6 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm md:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">{month.label}</p>
          <h2 className="mt-1 text-2xl font-black">Maya and Ben</h2>
        </div>
        <p className="max-w-xl text-sm text-stone-600">Enter confirmed marketing and research figures. Compass counts Ben’s new companies, first contacts and follow-ups automatically.</p>
      </div>

      <div className="mt-5 grid gap-4 text-sm font-bold text-stone-700 md:grid-cols-2">
        <div className="space-y-2 rounded-2xl bg-stone-50 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-black text-stone-950">Maya · Marketing</h3>
            <p>{totals.mayaPosts === '' ? '—' : totals.mayaPosts}{targets.mayaPosts !== undefined && ` / ${targets.mayaPosts}`} posts</p>
          </div>
          <p className="pb-1 text-xs font-medium leading-5 text-stone-600">Count regular posts when published. Track drafts separately, including work prepared for next month.</p>
          {field('mayaDrafts', 'Drafts prepared')}
          {field('mayaLinkedIn', 'LinkedIn posts published', targets.mayaLinkedIn)}
          {field('mayaFacebook', 'Facebook posts published', targets.mayaFacebook)}
          {field('mayaBlogs', 'Blogs published', targets.mayaBlogs)}
          {field('mayaNewsletters', 'Newsletters sent', targets.mayaNewsletters)}
          {field('mayaPacks', 'Networking packs delivered', targets.mayaPacks)}
          {field('mayaEnquiries', 'Enquiries from content')}
        </div>
        <div className="space-y-2 rounded-2xl bg-stone-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-black text-stone-950">Ben · Prospecting</h3>
            <Link href="/reports#daily-leads" className="text-xs text-red-700 hover:underline">View daily #ben report →</Link>
          </div>
          <p className="pb-1 text-xs font-medium leading-5 text-stone-600">Plan for 20 businesses per working day. Adjust active days for the pilot or time off. Check introductions before sending.</p>
          <label className="flex items-center gap-2">
            <span className="flex-1">Planned active days <span className="text-xs font-medium">({targets.weekdays} available)</span></span>
            <span className="mr-14 w-20">{input('benDays', 'Planned active days', String(targets.benDays ?? '—'), targets.weekdays)}</span>
          </label>
          {field('benResearched', 'Businesses researched', targets.benResearched)}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 py-2 pr-14 text-emerald-800">
            <p>#ben companies added <span className="text-[10px] uppercase">Live CRM</span></p>
            <strong className="pr-2 tabular-nums">{benCount}</strong>
          </div>
          {field('benDrafts', 'Introductions drafted')}
          {field('benBooked', 'Meetings booked')}
          {field('benHeld', 'Meetings held')}
          <p className="text-xs font-medium leading-5 text-stone-600">Companies added are already included in the CRM total. Research and drafts do not count as first contacts.</p>
        </div>
      </div>

      {month.key <= period.today && <PeopleContacted month={month.key} label={month.label}
        onRefresh={period.refreshContacts} />}
      <h3 className="mt-5 text-base font-black">Team activity</h3>
      <p className="mt-1 text-sm leading-6 text-stone-600">
        Ben’s first email, completed call or held meeting with each person counts once. Later activity with that person counts as follow-ups, even in a new month.
        Enter everyone else’s outreach under Other and record meaningful conversations manually.
      </p>
      {outreach === null && !period.loadingContacts && (
        <p role="alert" className="mt-2 text-sm font-semibold text-red-700">
          Ben’s outreach and the affected team totals are unavailable.{' '}
          <button type="button" className="underline" onClick={period.refreshContacts}>Retry</button>
        </p>
      )}
      <div className="mt-3 grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] items-center gap-2 text-right text-xs font-bold text-stone-600 sm:gap-x-5 sm:text-sm">
        <span className="text-left">Activity</span><span>Other</span><span>Ben</span><span>Team</span>
        {teamFields.map(field => (
          <div key={field.key} className="contents">
            <span className="text-left wrap-anywhere">{field.label}</span>
            {input(field.key, `Other · ${field.label}`)}
            {field.key === 'conversations' ? input('benConversations', 'Ben · Meaningful conversations')
              : outreachButton(field.key, field.label)}
            <span className="text-base font-black tabular-nums text-stone-950">{totals[field.key] === '' ? '—' : totals[field.key]}</span>
          </div>
        ))}
      </div>
      <div id={panelId}>
        {selected && outreach && (
          <div className="mt-3 overflow-hidden rounded-xl border border-emerald-200 text-sm">
            <ContactDetails key={selected} month={month.key} label={month.label} selection={selected}
              expectedCount={outreach[selected]} onRefresh={period.refreshContacts}
              onClose={() => { trigger.current?.focus(); setSelected(null) }} />
          </div>
        )}
      </div>
      {previous.length > 0 && (
        <details className="mt-3 text-xs leading-5 text-stone-500">
          <summary className="cursor-pointer font-bold">Previous manual figures · excluded from team totals</summary>
          {previous.map(([label, value]) => <p key={label}>{label} · {value}</p>)}
        </details>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
        <p role="status" className="text-xs font-bold text-stone-500">{status || 'Shared with the monthly scorecard'}</p>
        <button type="button" disabled={disabled} onClick={onSave}
          className="rounded-xl bg-stone-950 px-5 py-3 text-sm font-black text-white hover:bg-red-600 disabled:opacity-50">
          Save {month.shortLabel} activity and scorecard
        </button>
      </div>
    </section>
  )
}
