import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { loadMonthlyBenLeads } from '@/lib/dailyLeads'
import { loadBenOutreach, type OutreachByMonth } from '@/lib/teamContacts'
import { supabase } from '@/lib/supabaseClient'
import { warrantyToday as londonDate } from '@/lib/warrantyImportHelpers'
import { plans, type PlanKey } from './data'
import { selectPeriod, planProgress, type Metrics } from './strategy'

export function useStrategyPeriod() {
  const params = useSearchParams()
  const today = londonDate().slice(0, 7)
  const period = selectPeriod(today, params.get('plan'), params.get('month'))
  const { planKey, months, month } = period
  const [result, setResult] = useState<{ plan: PlanKey; counts: Record<string, number> | null }>()
  const [revision, setRevision] = useState(0)
  const [contactRevision, setContactRevision] = useState(0)
  const [contactResult, setContactResult] = useState<{ plan: PlanKey; through: string; data: OutreachByMonth | null }>()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const keys = months.map(item => item.key).filter(key => key >= '2026-12' && key <= today)
    loadBenOutreach(supabase, keys, signal).then(
      data => { if (!signal.aborted) setContactResult({ plan: planKey, through: today, data }) },
      () => { if (!signal.aborted) setContactResult({ plan: planKey, through: today, data: null }) },
    )
    return () => controller.abort()
  }, [months, planKey, contactRevision, today])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const keys = months.map(item => item.key).filter(key => key <= today)
    loadMonthlyBenLeads(supabase, keys, signal).then(
      counts => { if (!signal.aborted) setResult({ plan: planKey, counts }) },
      () => { if (!signal.aborted) setResult({ plan: planKey, counts: null }) },
    )
    return () => controller.abort()
  }, [months, planKey, revision, today])

  // A company may have been added or retagged since the plan loaded.
  const updateLeadCount = useCallback((key: string, count: number) => {
    setResult(current => {
      if (current?.plan !== planKey || !current.counts || current.counts[key] === count) return current
      return { ...current, counts: { ...current.counts, [key]: count } }
    })
  }, [planKey])

  function select(plan: PlanKey, key: string) {
    const url = new URL(window.location.href)
    url.searchParams.set('plan', plan)
    url.searchParams.set('month', key)
    window.history.replaceState(null, '', url)
  }

  const counts = result?.plan === planKey ? result.counts : undefined
  const contacts = contactResult?.plan === planKey && contactResult.through === today ? contactResult.data : undefined
  const outreach: OutreachByMonth = contacts ?? Object.fromEntries(
    months.filter(item => item.key >= '2026-12' && item.key <= today).map(item => [item.key, null]),
  )
  return {
    ...period, select, today, counts: counts ?? {}, updateLeadCount, outreach,
    loadingContacts: contacts === undefined,
    refreshContacts: () => { setContactResult(undefined); setContactRevision(value => value + 1) },
    query: `?plan=${planKey}&month=${month.key}`,
    leadStatus: counts === null ? 'error' : counts === undefined ? 'loading' : 'ready',
    retry: () => { setResult(undefined); setRevision(previous => previous + 1) },
  }
}

export type StrategyPeriod = ReturnType<typeof useStrategyPeriod>

export function PeriodPicker({ period, completed }: { period: StrategyPeriod; completed?: Record<string, number> }) {
  const { planKey, month, months, select, today } = period
  return (
    <div className="mb-6 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex flex-wrap items-center gap-3 text-sm font-black">
          Plan
          <select className="rounded-xl border border-stone-300 bg-white px-3 py-2"
            value={planKey} onChange={event => {
              const next = selectPeriod(today, event.target.value, month.key)
              select(next.planKey, next.month.key)
            }}>
            {Object.entries(plans).map(([key, plan]) => <option key={key} value={key}>{plan.label}</option>)}
          </select>
        </label>
        <p className="text-sm font-bold text-stone-600">{month.label} · {month.theme}</p>
      </div>
      <div className={`mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6 ${months.length > 6 ? 'lg:grid-cols-12' : ''}`}>
        {months.map(item => (
          <button key={item.key} type="button" aria-pressed={item.key === month.key}
            onClick={() => select(planKey, item.key)} title={item.theme}
            className="rounded-xl bg-stone-50 px-1 py-2 text-sm font-black text-stone-700 transition hover:bg-red-50 aria-pressed:bg-stone-950 aria-pressed:text-white">
            {item.shortLabel}
            {completed && <span className="mt-1 block text-xs font-medium">{completed[item.key]}/{item.tasks.length} done</span>}
          </button>
        ))}
      </div>
      {period.leadStatus === 'error' && <p role="alert" className="mt-3 text-sm text-red-700">
        Could not load #ben additions. <button type="button" onClick={period.retry} className="font-bold underline">Retry</button>
      </p>}
    </div>
  )
}

export function PlanProgress({ period, state }: { period: StrategyPeriod; state: Record<string, { metrics?: Metrics }> }) {
  const progress = planProgress(period.months, state, period.counts, period.outreach)
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Plan totals</p>
      <h2 className="mt-2 text-lg font-black">{period.label}</h2>
      <p className="mt-1 text-xs leading-5 text-stone-500">Recorded activity against planned work. A dash means no figure is available.</p>
      <dl className="mt-3 divide-y divide-stone-100">
        {progress.map(item => (
          <div key={item.label} className="flex items-baseline justify-between gap-2 py-2 text-xs font-bold text-stone-600">
            <dt>{item.label}</dt>
            <dd className="shrink-0 text-sm font-black tabular-nums text-stone-950">
              {item.value === '' ? '—' : item.value.toLocaleString('en-GB')}
              {'target' in item && item.target !== '' && <span className="text-xs text-stone-500"> / {item.target.toLocaleString('en-GB')}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
