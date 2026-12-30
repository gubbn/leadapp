import Link from 'next/link'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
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

function PeopleContacted({ month }: { month: string }) {
  const [counts, setCounts] = useState<Record<string, number> | null>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const { data, error } = await supabase.rpc('team_contact_counts', { p_month: month + '-01' }).abortSignal(signal)
      if (!signal.aborted) setCounts(error ? null : Object.fromEntries(
        (data ?? []).map((row: { agent: string; people: number }) => [row.agent, row.people]),
      ))
    }
    void load()
    return () => controller.abort()
  }, [month, revision])
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">
      {counts ? <>
        <span>People contacted this month</span>
        <span>Maya · {counts.Maya ?? 0}</span>
        <span>Ben · {counts.Ben ?? 0}</span>
        <span className="text-xs font-medium">Counted once per person for each agent in Compass.</span>
      </> : <span>{counts === null ? 'Contact sync unavailable.' : 'Loading confirmed contacts…'}</span>}
      <button type="button" className="ml-auto text-xs underline" disabled={counts === undefined}
        onClick={() => { setCounts(undefined); setRevision(value => value + 1) }}>Refresh contacts</button>
    </div>
  )
}

export default function TeamActivity({ period, metrics, disabled, status, onChange, onSave }: Props) {
  const { month, counts, leadStatus } = period
  if (month.key < '2026-12') return null
  const targets = monthlyTargets(month.key, metrics)
  const totals = teamMetrics(metrics)
  const benCount = counts[month.key] ?? (leadStatus === 'loading' ? '…' : '—')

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
        <p className="max-w-xl text-sm text-stone-600">Enter confirmed HQ figures for this month. Compass fills in #ben additions from company records.</p>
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

      {month.key <= period.today && <PeopleContacted key={month.key} month={month.key} />}
      <h3 className="mt-5 text-base font-black">Team activity</h3>
      <p className="mt-1 text-sm leading-6 text-stone-600">Count each action once. Credit conversations to the original source, even after a handover. Previous entries appear under Other. Subtract any figures you move to Maya or Ben.</p>
      <div className="mt-3 grid grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] items-center gap-2 text-right text-xs font-bold text-stone-600 sm:gap-x-5 sm:text-sm">
        <span className="text-left">Activity</span><span>Other</span><span>Ben</span><span>Maya</span><span>Team</span>
        {teamFields.map(field => (
          <div key={field.key} className="contents">
            <span className="text-left wrap-anywhere">{field.label}</span>
            {input(field.key, `Other · ${field.label}`)}
            {input(field.ben, `Ben · ${field.label}`)}
            {'maya' in field ? input(field.maya, `Maya · ${field.label}`) : <span className="pr-2 text-stone-400">—</span>}
            <span className="text-base font-black tabular-nums text-stone-950">{totals[field.key] === '' ? '—' : totals[field.key]}</span>
          </div>
        ))}
      </div>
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
