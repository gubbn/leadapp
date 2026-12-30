'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { isTeamField, metricKey, teamMetrics } from '@/app/playbook/strategy'
import { PeriodPicker, PlanProgress, useStrategyPeriod, type StrategyPeriod } from '@/app/playbook/StrategyPeriod'
import BenCompanyCount from '@/app/playbook/BenCompanyCount'
import { ContactDetails } from '@/app/playbook/PeopleContacted'
import TeamActivity from '@/app/playbook/TeamActivity'
import { supabase } from '@/lib/supabaseClient'
import {
  scorecardFields,
  scorecardTargetsByMonth,
} from '@/app/playbook/data'

type MetricValue = number | ''

type StateValue = {
  note?: string
  metrics?: Record<string, MetricValue>
}

type StateRow = {
  state_key: string
  value: StateValue
}

type DealSnapshot = {
  stage: string
  annual_value: number | null
}

type LiveMetrics = {
  targets: number
  opportunities: number
  wins: number
  activeDeals: number
  openPipelineValue: number
}

const EMPTY_LIVE_METRICS: LiveMetrics = {
  targets: 0,
  opportunities: 0,
  wins: 0,
  activeDeals: 0,
  openPipelineValue: 0,
}

function reviewKey(month: string) {
  return `month:${month}:scorecard-review`
}

export default function ScorecardWorkspace() {
  const period = useStrategyPeriod()
  const { month, months: playbookMonths } = period
  const [state, setState] = useState<Record<string, StateValue>>({})
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics>(EMPTY_LIVE_METRICS)
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [metricStatus, setMetricStatus] = useState<Record<string, string>>({})
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    const [stateResult, targetsResult, qualifiedResult, winsResult, dealsResult] = await Promise.all([
      supabase.from('marketing_playbook_state').select('state_key,value'),
      supabase.from('companies').select('id', { count: 'exact', head: true }),
      supabase.from('companies').select('id', { count: 'exact', head: true }).eq('prospecting_status', 'qualified'),
      supabase.from('companies').select('id', { count: 'exact', head: true }).eq('relationship_status', 'customer'),
      supabase.from('deals').select('stage,annual_value'),
    ])

    const firstError = [
      stateResult.error,
      targetsResult.error,
      qualifiedResult.error,
      winsResult.error,
      dealsResult.error,
    ].find(Boolean)

    if (firstError) {
      setError(firstError.code === '42P01' ? 'The playbook database table has not been installed yet.' : firstError.message)
      setLoading(false)
      return
    }

    const nextState: Record<string, StateValue> = {}
    for (const row of (stateResult.data ?? []) as StateRow[]) nextState[row.state_key] = row.value ?? {}
    setState(nextState)
    setLoaded(true)
    setMetricStatus({})

    const deals = (dealsResult.data ?? []) as DealSnapshot[]
    const activeDeals = deals.filter((deal) => !['won', 'lost', 'nurture'].includes(deal.stage))
    setLiveMetrics({
      targets: targetsResult.count ?? 0,
      opportunities: qualifiedResult.count ?? 0,
      wins: winsResult.count ?? 0,
      activeDeals: activeDeals.length,
      openPipelineValue: activeDeals.reduce((sum, deal) => sum + Number(deal.annual_value ?? 0), 0),
    })
    setLoading(false)
  }, [])

  useEffect(() => {
    // Initial client-side hydration from Supabase.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function persist(key: string, value: StateValue) {
    const previous = state[key]
    setState((current) => ({ ...current, [key]: value }))
    setSavingKeys((current) => new Set(current).add(key))
    setError('')
    setSavedMessage('')

    const { error: saveError } = await supabase.from('marketing_playbook_state').upsert({
      state_key: key,
      value,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'state_key' })

    setSavingKeys((current) => {
      const next = new Set(current)
      next.delete(key)
      return next
    })

    if (saveError) {
      if (value.metrics) setMetricStatus(current => ({ ...current, [key]: 'Could not save. Try saving again.' }))
      setState((current) => {
        const next = { ...current }
        if (previous) next[key] = previous
        else delete next[key]
        return next
      })
      setError(saveError.message)
      return
    }

    if (value.metrics) setMetricStatus(current => ({ ...current, [key]: 'Scorecard saved' }))
    setSavedMessage('Scorecard saved')
  }

  const selectedMetricKey = metricKey(month.key)
  const selectedReviewKey = reviewKey(month.key)
  const metrics = state[selectedMetricKey]?.metrics ?? {}
  const team = teamMetrics(metrics, period.outreach[month.key])
  const saving = savingKeys.has(selectedMetricKey)
  const locked = loading || !loaded || saving
  const status = loading ? 'Loading scorecard…' : !loaded ? 'Scorecard unavailable' : saving ? 'Saving…' : metricStatus[selectedMetricKey]
  function changeMetric(key: string, value: number | '') {
    setMetricStatus(current => ({ ...current, [selectedMetricKey]: 'Unsaved scorecard changes' }))
    setState(current => ({
      ...current,
      [selectedMetricKey]: { metrics: { ...current[selectedMetricKey]?.metrics, [key]: value } },
    }))
  }
  function saveMetrics() {
    void persist(selectedMetricKey, { metrics })
  }
  const targets = scorecardTargetsByMonth[month.key] ?? {}
  const autoMetrics: Record<string, number> = {
    targets: liveMetrics.targets,
    opportunities: liveMetrics.opportunities,
    wins: liveMetrics.wins,
  }
  const resolvedMetrics: Record<string, MetricValue> = { ...team, ...autoMetrics }

  const funnel = [
    { label: 'Contact to conversation', value: conversion(team.conversations, team.contacts) },
    { label: 'Conversation to opportunity', value: conversion(autoMetrics.opportunities, team.conversations) },
    { label: 'Opportunity to proposal', value: conversion(metrics.proposals, autoMetrics.opportunities) },
    { label: 'Proposal to win', value: conversion(autoMetrics.wins, metrics.proposals) },
  ]

  const checks = playbookMonths.reduce((sum, item) =>
    sum + Number(state[metricKey(item.key)]?.metrics?.checks || 0), 0)

  const strategicProgress = [
    { label: 'Named targets', value: liveMetrics.targets, target: 200 },
    { label: 'Health checks', value: checks, target: 24 },
    { label: 'Qualified opportunities', value: liveMetrics.opportunities, target: 30 },
    { label: 'Signed clients', value: liveMetrics.wins, target: 5 },
  ]

  const measuredCount = scorecardFields.filter((field) => resolvedMetrics[field.key] !== '' && resolvedMetrics[field.key] !== undefined).length

  return (
    <>
      <section className="border-b border-stone-800 bg-stone-950 text-white">
        <div className="mx-auto max-w-7xl px-4 py-10 md:py-12">
          <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="max-w-3xl">
              <p className="text-xs font-black uppercase tracking-[0.22em] text-red-400">Strategy</p>
              <h1 className="mt-4 text-4xl font-black tracking-tight md:text-5xl">Monthly sales scorecard</h1>
              <p className="mt-4 max-w-2xl text-base leading-7 text-stone-300">Compare results with targets, check conversion rates and record what to change next month.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href={'/playbook' + period.query} className="rounded-xl bg-red-600 px-4 py-3 text-sm font-black text-white transition hover:bg-red-500">Back to playbook</Link>
                <Link href="/reports" className="rounded-xl border border-stone-700 px-4 py-3 text-sm font-black text-stone-200 transition hover:border-stone-500">Open operational reports</Link>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
              <HeroMetric label="Active deals" value={liveMetrics.activeDeals} />
              <HeroMetric label="Open pipeline" value={formatCurrency(liveMetrics.openPipelineValue)} />
              <HeroMetric label="Sales fields measured" value={`${measuredCount}/${scorecardFields.length}`} />
              <HeroMetric label="Saved status" value={status || savedMessage || 'Ready'} small />
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-8">
        {error ? (
          <div className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
            <span>{error}</span>
            <button type="button" onClick={() => void load()} className="rounded-lg bg-white px-3 py-2">Retry</button>
          </div>
        ) : null}

        <section className="mb-6 overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-100 p-5 md:p-7">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">{period.label}</p>
            <h2 className="mt-2 text-2xl font-black text-stone-950">Progress by month</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-stone-50 text-[10px] font-black uppercase tracking-wide text-stone-500">
                <tr>{['Month', 'Maya posts', 'Ben researched', '#ben added', 'First contacts', 'Follow-ups', 'Conversations', 'Checks', 'Proposals', 'Contract value'].map(label => (
                  <th key={label} className="px-4 py-3">{label}</th>
                ))}</tr>
              </thead>
              <tbody>
                {playbookMonths.map((item) => {
                  const row = teamMetrics(state[metricKey(item.key)]?.metrics ?? {}, period.outreach[item.key])
                  return (
                    <tr key={item.key} className="border-t border-stone-100">
                      <td className="px-4 py-4 font-black text-stone-900">{item.label}</td>
                      <MetricCell value={row.mayaPosts} />
                      <MetricCell value={row.benResearched} />
                      <td className="px-2 py-2"><BenCompanyCount period={period} month={item} compact /></td>
                      <OutreachCell period={period} month={item} metric="contacts" total={row.contacts} />
                      <OutreachCell period={period} month={item} metric="followUps" total={row.followUps} />
                      <MetricCell value={row.conversations} />
                      <MetricCell value={row.checks} />
                      <MetricCell value={row.proposals} />
                      <MetricCell value={row.contractValue} currency />
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <PeriodPicker period={period} />
        <TeamActivity period={period} metrics={metrics} disabled={locked}
          status={status} onChange={changeMetric} onSave={saveMetrics} />

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <section className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
              <div className="flex flex-col justify-between gap-4 border-b border-stone-200 bg-stone-50 p-5 md:flex-row md:items-end md:p-7">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Monthly actuals</p>
                  <h2 className="mt-2 text-2xl font-black text-stone-950">{month.label}</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500">Green fields show current CRM totals across all months. Team totals come from the activity above. Enter the remaining monthly results and save.</p>
                </div>
                <p className="rounded-full bg-white px-3 py-2 text-xs font-black text-stone-500">{month.target}</p>
              </div>

              <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3 md:p-7">
                {scorecardFields.map((field) => {
                  const isAutomatic = field.key in autoMetrics
                  const combined = isTeamField(month.key, field.key)
                  const value = resolvedMetrics[field.key] ?? ''
                  const target = targets[field.key]
                  return (
                    <label key={field.key} className={`rounded-2xl border p-4 ${isAutomatic ? 'border-emerald-200 bg-emerald-50' : 'border-stone-200 bg-white'}`}>
                      <span className="flex items-start justify-between gap-3">
                        <span className="text-sm font-black leading-5 text-stone-800">{field.label}</span>
                        {isAutomatic ? <span className="rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-black uppercase text-emerald-700">Live CRM</span> : combined ? <span className="text-[10px] font-black uppercase text-stone-500">Team total</span> : null}
                      </span>
                      <input
                        type="number"
                        min="0"
                        value={value}
                        disabled={locked}
                        readOnly={isAutomatic || combined}
                        onChange={event => changeMetric(field.key, event.target.value === '' ? '' : Number(event.target.value))}
                        className={`form-input mt-4 text-right text-xl font-black ${isAutomatic ? 'cursor-not-allowed border-emerald-200 bg-white text-emerald-800' : ''}`}
                      />
                      <span className="mt-2 flex items-center justify-between text-xs font-bold text-stone-400">
                        <span>{target === undefined ? 'No fixed target' : `Target ${formatMetric(field.key, target)}`}</span>
                        {target !== undefined && typeof value === 'number' ? <StatusPill value={value} target={target} /> : null}
                      </span>
                    </label>
                  )
                })}
              </div>

              <div className="flex flex-col gap-3 border-t border-stone-100 p-5 sm:flex-row sm:items-center sm:justify-between md:px-7">
                <p className="text-xs font-bold text-stone-400">{status || 'Ready to save'}</p>
                <button type="button" disabled={locked} onClick={saveMetrics} className="rounded-xl bg-stone-950 px-5 py-3 text-sm font-black text-white transition hover:bg-red-600 disabled:opacity-50">Save {month.shortLabel} scorecard</button>
              </div>
            </section>

            <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm md:p-7">
              <div className="flex flex-col justify-between gap-3 border-b border-stone-100 pb-5 sm:flex-row sm:items-end">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Sales funnel</p>
                  <h2 className="mt-2 text-2xl font-black text-stone-950">Conversion rates by stage</h2>
                </div>
                <p className="text-xs font-bold text-stone-400">CRM stages use current totals. Missing figures are excluded.</p>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {funnel.map((item) => <div key={item.label} className="rounded-2xl bg-stone-50 p-4"><p className="text-xs font-bold leading-5 text-stone-500">{item.label}</p><p className="mt-2 text-3xl font-black text-stone-950">{item.value === null ? '—' : `${item.value}%`}</p></div>)}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <PlanProgress period={period} state={state} />
            {period.planKey === 'original' && (
              <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Six-month outcomes</p>
                <div className="mt-4 space-y-4">
                  {strategicProgress.map((item) => {
                    const percent = Math.round((item.value / item.target) * 100)
                    return <div key={item.label}><div className="flex items-end justify-between gap-3"><div><p className="text-xs font-bold text-stone-500">{item.label}</p><p className="mt-1 text-xl font-black text-stone-950">{item.value} <span className="text-xs text-stone-400">/ {item.target}</span></p></div><span className="text-xs font-black text-red-600">{percent}%</span></div><ProgressBar value={percent} /></div>
                  })}
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Monthly review</p>
              <h2 className="mt-2 text-xl font-black text-stone-950">Results and next steps</h2>
              <p className="mt-2 text-xs leading-5 text-stone-500">Which of Maya’s topics generated enquiries? Which of Ben’s introductions led to meetings? What will you change next month?</p>
              <textarea rows={8} value={state[selectedReviewKey]?.note ?? ''} onChange={(event) => setState((current) => ({ ...current, [selectedReviewKey]: { note: event.target.value } }))} onBlur={(event) => void persist(selectedReviewKey, { note: event.target.value.trim() })} className="form-input mt-4 resize-y" placeholder="Example: Conversations improved, but too few moved to proposals. Tighten discovery qualification and book proposal reviews before sending documents." />
              <p className="mt-3 text-[10px] font-bold uppercase tracking-wide text-stone-400">Saved when you leave the field</p>
            </section>

            <section className="rounded-2xl border border-red-200 bg-red-50 p-5">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Friday routine</p>
              <ol className="mt-3 space-y-3 text-sm font-bold leading-5 text-red-950"><li>1. Complete the missing actuals.</li><li>2. Check conversion rates at each stage.</li><li>3. Explain the most important gap.</li><li>4. Choose one change for next week.</li></ol>
            </section>
          </aside>
        </div>
      </section>
    </>
  )
}

function conversion(numerator: MetricValue | undefined, denominator: MetricValue | undefined) {
  if (numerator === undefined || numerator === '') return null
  const top = numerator
  const bottom = Number(denominator || 0)
  return bottom > 0 ? Math.round((top / bottom) * 100) : null
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(value)
}

function formatMetric(key: string, value: number) {
  return key === 'contractValue' ? formatCurrency(value) : value.toLocaleString('en-GB')
}

function HeroMetric({ label, value, small = false }: { label: string; value: number | string; small?: boolean }) {
  return <div className="min-w-32 rounded-2xl border border-white/10 bg-white/5 p-4"><p className="text-[10px] font-black uppercase tracking-wide text-stone-400">{label}</p><p className={`mt-2 font-black text-white ${small ? 'text-lg' : 'text-2xl'}`}>{value}</p></div>
}

function StatusPill({ value, target }: { value: number; target: number }) {
  const percent = target > 0 ? Math.round((value / target) * 100) : 100
  const met = percent >= 100
  return <span className={`rounded-full px-2 py-1 text-[9px] font-black uppercase ${met ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{met ? 'Target met' : `${percent}%`}</span>
}

function MetricCell({ value, currency = false }: { value: MetricValue | undefined; currency?: boolean }) {
  return <td className="px-4 py-4 font-bold text-stone-600">{value === '' || value === undefined ? '—' : currency ? formatCurrency(Number(value)) : Number(value).toLocaleString('en-GB')}</td>
}

function OutreachCell({ period, month, metric, total }: {
  period: StrategyPeriod
  month: StrategyPeriod['month']
  metric: 'contacts' | 'followUps'
  total: MetricValue
}) {
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const label = metric === 'contacts' ? 'First contacts' : 'Follow-ups'
  const title = `${label} · ${month.label}`
  const ben = period.outreach[month.key]?.[metric]

  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])

  function close() {
    dialog.current?.close()
  }

  return (
    <td className="px-2 py-2">
      <button type="button" disabled={total === ''} aria-haspopup="dialog"
        aria-label={`${title} · ${total === '' ? 'unavailable' : total}`} onClick={() => setOpen(true)}
        className="group flex items-center gap-1 rounded-xl px-2 py-2 font-black text-emerald-800 tabular-nums enabled:hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:text-stone-600">
        <span className="underline-offset-2 group-enabled:underline">{total === '' ? '—' : total.toLocaleString('en-GB')}</span>
        <ChevronRight aria-hidden="true" className="size-4 group-disabled:invisible" />
      </button>
      {open && (
        <dialog ref={dialog} onClose={() => setOpen(false)} aria-label={title}
          className="m-auto w-[min(54rem,94vw)] rounded-2xl bg-white text-left text-sm font-normal text-stone-950 shadow-xl backdrop:bg-black/40">
          {total !== '' && ben !== undefined ? (
            <>
              <div className="bg-emerald-50 px-4 py-3 text-emerald-950">
                <p className="font-bold tabular-nums">
                  Team total {total.toLocaleString('en-GB')} · Ben {ben.toLocaleString('en-GB')} · Other {(total - ben).toLocaleString('en-GB')}
                </p>
                {total > ben && <p className="mt-1 text-xs">Other is entered manually, so only Ben’s activity has names and dates.</p>}
              </div>
              <ContactDetails selection={metric} month={month.key} label={month.label} expectedCount={ben}
                onClose={close} onRefresh={period.refreshContacts} />
            </>
          ) : (
            <div className="p-5">
              <div className="mb-3 flex items-center justify-between gap-4">
                <h2 className="font-black">{title}</h2>
                <button type="button" className="py-2 font-bold text-stone-600 hover:underline" onClick={close}>Close</button>
              </div>
              {total !== '' ? (
                <p>Manual total {total.toLocaleString('en-GB')}. The Scorecard stores no names or dates for manual entries.</p>
              ) : period.loadingContacts ? <p role="status">Refreshing contacts…</p> : (
                <p role="alert">Could not refresh contacts.{' '}
                  <button type="button" className="font-bold underline" onClick={period.refreshContacts}>Try again</button>
                </p>
              )}
            </div>
          )}
        </dialog>
      )}
    </td>
  )
}

function ProgressBar({ value }: { value: number }) {
  return <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-red-600" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></div>
}
