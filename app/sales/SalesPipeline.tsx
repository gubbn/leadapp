'use client'

import Link from 'next/link'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react'
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { activeDealStages, dealStages as allDealStages, DealStage, formatCurrency, formatShortDate, normalizeDealStage, stageFor } from '@/lib/crm'

type Company = { id: string; company_name: string }
type Deal = {
  id: string
  company_id: string
  name: string
  stage: DealStage
  annual_value: number | null
  number_of_users: number | null
  next_action: string | null
  next_action_due: string | null
  probability: number
  source: string | null
  updated_at: string
  stage_changed_at: string
  abandoned_by?: 'us' | 'lead' | null
  companies: Company | Company[] | null
}
type StageActivity = { deal_id: string | null; occurred_at: string }
type MoveDeal = (deal: Deal, stage: DealStage, abandonedBy?: 'us' | 'lead' | null) => Promise<void>
const stagePageSize = 3
const dateTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

function companyFor(deal: Deal) {
  return Array.isArray(deal.companies) ? deal.companies[0] : deal.companies
}

// Keep totals and search complete when the pipeline exceeds the API row limit.
async function allPages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = []
  for (;;) {
    const { data, error } = await read(rows.length, rows.length + 499)
    if (error || !data) return { data: [], error }
    rows.push(...data)
    if (data.length < 500) return { data: rows, error: null }
  }
}

export default function SalesPipeline() {
  const [deals, setDeals] = useState<Deal[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [view, setView] = useState<'active' | 'closed'>('active')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('recent')
  const [focus, setFocus] = useState<DealStage>()

  const load = useCallback(async () => {
    setLoading(true)
    const [dealResult, companyResult, stageActivityResult] = await Promise.all([
      // Older databases omit abandoned_by. Read the columns available on each row.
      allPages((from, to) => supabase.from('deals').select('*,companies(id,company_name)').order('updated_at', { ascending: false }).order('id').range(from, to)),
      allPages((from, to) => supabase.from('companies').select('id,company_name').order('company_name').order('id').range(from, to)),
      allPages((from, to) => supabase.from('crm_activities').select('deal_id,occurred_at').eq('activity_type', 'status_change').not('deal_id', 'is', null).order('occurred_at', { ascending: false }).order('id').range(from, to)),
    ])
    setError((dealResult.error || companyResult.error || stageActivityResult.error)?.message ?? '')
    const latestStageChange = new Map<string, string>()
    for (const activity of (stageActivityResult.data ?? []) as StageActivity[]) {
      if (activity.deal_id && !latestStageChange.has(activity.deal_id)) latestStageChange.set(activity.deal_id, activity.occurred_at)
    }
    setDeals(((dealResult.data ?? []) as Deal[]).map((deal) => {
      const stage = normalizeDealStage(deal.stage)
      return { ...deal, stage, probability: stageFor(stage).probability, stage_changed_at: latestStageChange.get(deal.id) ?? deal.updated_at }
    }))
    setCompanies((companyResult.data ?? []) as Company[])
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const activeDeals = deals.filter((deal) => !['won', 'lost', 'nurture', 'abandoned'].includes(deal.stage))
  const closedDeals = deals.filter((deal) => ['won', 'lost', 'nurture', 'abandoned'].includes(deal.stage))
  const pipelineValue = activeDeals.reduce((sum, deal) => sum + Number(deal.annual_value ?? 0), 0)
  const weightedValue = activeDeals.reduce((sum, deal) => sum + Number(deal.annual_value ?? 0) * deal.probability / 100, 0)
  const wonValue = deals.filter((deal) => deal.stage === 'won').reduce((sum, deal) => sum + Number(deal.annual_value ?? 0), 0)
  const shownStages = view === 'active' ? activeDealStages : allDealStages.filter((stage) => ['won', 'lost', 'nurture', 'abandoned'].includes(stage.key))
  const query = search.trim().toLowerCase()
  const matchesQuery = (deal: Deal) => !query || [deal.name, companyFor(deal)?.company_name, deal.next_action, deal.source]
    .some(text => text?.toLowerCase().includes(query))
  const results = { active: activeDeals.filter(matchesQuery), closed: closedDeals.filter(matchesQuery) }
  const matches = results[view]
  matches.sort((a, b) => {
    if (sort === 'due') return (a.next_action_due || '9999').localeCompare(b.next_action_due || '9999')
    if (sort === 'value') return Number(b.annual_value) - Number(a.annual_value)
    return b.updated_at.localeCompare(a.updated_at)
  })
  const columns = shownStages.map(stage => ({ stage, items: matches.filter(deal => deal.stage === stage.key) }))
  const selected = focus ?? columns.find(column => column.items.length)?.stage.key ?? shownStages[0].key

  async function moveDeal(deal: Deal, stage: DealStage, abandonedBy: 'us' | 'lead' | null = null) {
    if (stage === 'abandoned' && (deal.abandoned_by === undefined || abandonedBy === null)) return
    const probability = stageFor(stage).probability
    const changedAt = new Date().toISOString()
    const update = {
      stage,
      probability,
      ...(deal.abandoned_by !== undefined ? { abandoned_by: stage === 'abandoned' ? abandonedBy : null } : {}),
      updated_at: changedAt,
    }
    setDeals((current) => current.map((item) => item.id === deal.id ? { ...item, ...update, stage_changed_at: changedAt } : item))
    const { error: saveError } = await supabase.from('deals').update(update).eq('id', deal.id)
    if (saveError) { await load(); setError(saveError.message); return }
    const { error: activityError } = await supabase.from('crm_activities').insert({
      activity_type: 'status_change',
      summary: `Deal moved to ${stageFor(stage).label}${stage === 'abandoned' ? ` by ${abandonedBy === 'us' ? 'us' : 'the lead'}` : ''}.`,
      company_id: deal.company_id,
      deal_id: deal.id,
      occurred_at: changedAt,
    })
    if (activityError) setError(`Stage changed, but its timestamp could not be logged: ${activityError.message}`)
  }

  return <section className="mx-auto max-w-[100rem] px-3 py-5 sm:px-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-black tracking-tight text-stone-950 md:text-3xl">Sales pipeline</h1>
      <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2.5 text-sm! font-bold! text-white shadow-sm hover:bg-red-700">
        <Plus size={16} /> New opportunity
      </button>
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p>}
    {showForm && <DealForm companies={companies} onClose={() => setShowForm(false)} onSaved={async () => {
      setView('active')
      setFocus('new')
      setSearch('')
      setSort('recent')
      await load()
    }} />}
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 shadow-sm md:grid-cols-4">
      <Metric label="Open deals" value={activeDeals.length} />
      <Metric label="Pipeline value" value={formatCurrency(pipelineValue)} />
      <Metric label="Weighted forecast" value={formatCurrency(weightedValue)} />
      <Metric label="Won annual value" value={formatCurrency(wonValue)} />
    </div>
    <div className="my-4 grid gap-2 md:flex md:items-center md:justify-between md:gap-3">
      <div className="flex min-w-0 gap-1 rounded-xl border border-stone-200 bg-white p-1 md:shrink-0">
        {(['active', 'closed'] as const).map(key => <button key={key} aria-pressed={view === key}
          onClick={() => { setView(key); setFocus(undefined) }}
          className={'flex-auto rounded-lg px-1.5 py-2 text-xs! font-bold! sm:px-3 sm:text-sm! ' + (view === key ? 'bg-stone-950 text-white' : 'text-stone-600 hover:bg-stone-100')}>
          {key === 'active' ? 'Active pipeline' : 'Nurtured & closed'}
          <span className="ml-2 tabular-nums opacity-80">{results[key].length}</span>
        </button>)}
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 md:max-w-md md:flex-1">
        <label className="relative min-w-0">
          <Search aria-hidden size={16} className="absolute left-3 top-3 text-stone-500" />
          <input type="search" aria-label="Search pipeline" placeholder="Search deals" value={search}
            onChange={e => { setSearch(e.target.value); setFocus(undefined) }}
            className="form-input h-10 pl-9! text-sm!" />
        </label>
        <select aria-label="Sort pipeline" value={sort} onChange={event => setSort(event.target.value)}
          className="form-input h-10 w-auto! px-2! py-1! text-sm!">
          <option value="recent">Last updated</option>
          <option value="due">Next action due</option>
          <option value="value">Highest value</option>
        </select>
      </div>
    </div>
    {loading ? <p className="rounded-2xl bg-white p-6 text-sm font-bold text-stone-500">Loading pipeline…</p>
      : query && !matches.length ? <div role="status" className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <p className="font-bold">No matching opportunities in this view.</p>
        <button onClick={() => setSearch('')} className="mt-2 text-sm! font-bold! text-red-700 hover:underline">Clear search</button>
      </div> : <>
        <select aria-label="Show stage" value={selected} onChange={e => setFocus(e.target.value as DealStage)}
          className="form-input mb-3 xl:hidden">
          {columns.map(({ stage, items }) => <option key={stage.key} value={stage.key}>{stage.label} ({items.length})</option>)}
        </select>
        <div className={'grid items-start gap-3 ' + (view === 'active' ? 'xl:grid-cols-5' : 'xl:grid-cols-4')}>
          {columns.map(({ stage, items }) => <StageColumn key={stage.key + ':' + query + ':' + sort} stage={stage}
            items={items} searching={!!query} selected={selected === stage.key} onMove={moveDeal} />)}
        </div>
      </>}
  </section>
}

function StageColumn({ stage, items, selected, searching, onMove }: {
  stage: (typeof allDealStages)[number]; items: Deal[]; selected: boolean; searching: boolean; onMove: MoveDeal
}) {
  const [page, setPage] = useState(0)
  const count = Math.ceil(items.length / stagePageSize)
  const current = Math.max(0, Math.min(page, count - 1))
  const start = current * stagePageSize
  const value = items.reduce((sum, deal) => sum + Number(deal.annual_value ?? 0), 0)
  const arrow = 'grid h-7 w-7 place-items-center rounded-lg bg-white text-stone-700 hover:text-red-700 disabled:opacity-35'
  return <section aria-label={stage.label}
    className={'min-w-0 rounded-2xl bg-stone-200/65 p-2.5 ' + (selected ? '' : 'hidden xl:block')}>
    <header className="px-1 pb-3 pt-1">
      <div className="flex items-center justify-between gap-1">
        <h2 className="text-sm font-black text-stone-950">{stage.label}</h2>
        <span title="Win probability" className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-stone-600">{stage.probability}%</span>
      </div>
      <p className="mt-0.5 text-xs font-semibold text-stone-600">
        {items.length} {searching ? items.length === 1 ? 'match' : 'matches' : items.length === 1 ? 'deal' : 'deals'} · {formatCurrency(value)}
      </p>
    </header>
    {count > 1 && <div className="mb-2 flex items-center justify-between gap-1">
      <button aria-label={'Previous ' + stage.label + ' page'} className={arrow} disabled={!current} onClick={() => setPage(current - 1)}>
        <ChevronLeft size={15} />
      </button>
      <select aria-label={stage.label + ' page'} className="min-w-0 rounded-lg bg-transparent px-1 py-1 text-xs! font-bold! text-stone-700"
        value={current} onChange={event => setPage(Number(event.target.value))}>
        {Array.from({ length: count }, (_, index) => {
          const from = index * stagePageSize
          return <option key={index} value={index}>{from + 1}–{Math.min(from + stagePageSize, items.length)} of {items.length}</option>
        })}
      </select>
      <button aria-label={'Next ' + stage.label + ' page'} className={arrow} disabled={current >= count - 1} onClick={() => setPage(current + 1)}>
        <ChevronRight size={15} />
      </button>
    </div>}
    {items.length ? <div className="grid items-start gap-2 md:grid-cols-3 xl:grid-cols-1">
      {items.slice(start, start + stagePageSize).map(deal => <DealCard key={deal.id} deal={deal} onMove={onMove} />)}
    </div> : <p className="rounded-xl border border-dashed border-stone-300 bg-white/60 p-4 text-center text-xs text-stone-500">
      {searching ? 'No matches' : 'No deals in this stage'}
    </p>}
  </section>
}

function DealCard({ deal, onMove }: { deal: Deal; onMove: MoveDeal }) {
  const dealStages = allDealStages.filter(stage =>
    stage.key !== 'abandoned' || deal.abandoned_by !== undefined || deal.stage === 'abandoned')
  const company = companyFor(deal)
  const overdue = deal.next_action_due && deal.next_action_due < new Date().toISOString().slice(0, 10)
  const [expanded, setExpanded] = useState(false)
  const [pendingStage, setPendingStage] = useState<DealStage>(deal.stage)
  const [abandonedBy, setAbandonedBy] = useState<'us' | 'lead' | ''>(deal.abandoned_by ?? '')
  function chooseStage(stage: DealStage) {
    setPendingStage(stage)
    if (stage !== 'abandoned' && stage !== deal.stage) void onMove(deal, stage)
  }
  const action = deal.stage === 'nurture' ? 'Continue nurturing this relationship'
    : deal.stage === 'abandoned' ? 'Abandoned by ' + (deal.abandoned_by === 'us' ? 'us' : 'lead')
    : deal.next_action || 'No next action set'
  const control = 'min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs! font-semibold! text-stone-700'
  return <article className="min-w-0 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
    <div className="flex items-start justify-between gap-2">
      <Link href={'/sales/' + deal.id} title={deal.name} className={'min-w-0 text-sm font-black text-stone-950 hover:text-red-700 ' + (expanded ? 'wrap-anywhere' : 'truncate')}>
        {deal.name}
      </Link>
      <strong className="shrink-0 text-sm tabular-nums">{formatCurrency(deal.annual_value)}</strong>
    </div>
    <Link href={'/companies/' + deal.company_id} className={'block text-xs font-bold text-red-700 hover:underline ' + (expanded ? 'wrap-anywhere' : 'truncate')}>
      {company?.company_name ?? 'Company'}
    </Link>
    <div className="my-2 text-xs text-stone-600">
      <p title={action} className={expanded ? 'wrap-anywhere' : 'truncate'}>{action}</p>
      <p className={'mt-1 flex items-center gap-1.5 font-semibold ' + (deal.stage === 'nurture' ? 'text-amber-800' : overdue ? 'text-red-700' : '')}>
        <CalendarDays size={13} aria-hidden />
        {deal.stage === 'nurture' ? 'Updated ' + dateTime.format(new Date(deal.updated_at)) : formatShortDate(deal.next_action_due)}
      </p>
    </div>
    <div className="flex items-center gap-2">
      <select aria-label={'Stage for ' + deal.name} value={pendingStage} onChange={event => chooseStage(event.target.value as DealStage)} className={control}>
        {dealStages.map(stage => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
      </select>
      <button type="button" aria-expanded={expanded} aria-label={'Details for ' + deal.name} title={expanded ? 'Hide details' : 'Show details'}
        onClick={() => setExpanded(!expanded)} className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-100">
        <ChevronDown size={16} className={expanded ? 'rotate-180' : ''} />
      </button>
    </div>
    {pendingStage === 'abandoned' && deal.stage !== 'abandoned' && <div className="mt-2 flex gap-2">
      <select aria-label="Abandoned by" value={abandonedBy} onChange={event => setAbandonedBy(event.target.value as 'us' | 'lead')} className={control}>
        <option value="">Abandoned by…</option><option value="us">By us</option><option value="lead">By lead</option>
      </select>
      <button type="button" disabled={!abandonedBy} onClick={() => void onMove(deal, 'abandoned', abandonedBy || null)}
        className="rounded-lg bg-red-600 px-2 text-xs! font-bold! text-white disabled:opacity-40">Confirm</button>
    </div>}
    {expanded && <div className="mt-2 space-y-1 border-t border-stone-200 pt-2 text-xs text-stone-600">
      <p className="wrap-anywhere">{deal.number_of_users ?? '?'} users{deal.source && ' · ' + deal.source}</p>
      <p>Stage changed {dateTime.format(new Date(deal.stage_changed_at))}</p>
    </div>}
  </article>
}

function DealForm({ companies, onClose, onSaved }: { companies: Company[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const selectedCompanyName = useMemo(() => new Map(companies.map((company) => [company.id, company.company_name])), [companies])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const companyId = String(form.get('company_id') || '')
    const changedAt = new Date().toISOString()
    setSaving(true)
    const { data, error: saveError } = await supabase.from('deals').insert({ company_id: companyId, name: String(form.get('name') || '').trim() || `${selectedCompanyName.get(companyId) ?? 'Company'} managed IT opportunity`, annual_value: Number(form.get('annual_value') || 0) || null, number_of_users: Number(form.get('number_of_users') || 0) || null, source: String(form.get('source') || '').trim() || null, next_action: String(form.get('next_action') || '').trim() || null, next_action_due: String(form.get('next_action_due') || '') || null, stage: 'new', probability: stageFor('new').probability, updated_at: changedAt }).select('id').single()
    if (saveError) { setError(saveError.message); setSaving(false); return }
    const { error: activityError } = await supabase.from('crm_activities').insert({ activity_type: 'status_change', summary: `Deal created at ${stageFor('new').label}.`, company_id: companyId, deal_id: data.id, occurred_at: changedAt })
    if (activityError) { setError(`Deal created, but its initial status timestamp could not be logged: ${activityError.message}`); setSaving(false); await onSaved(); return }
    await onSaved()
    onClose()
  }
  return <section className="mb-6 rounded-2xl border border-red-200 bg-white p-5 shadow-lg"><div className="mb-5 flex items-center justify-between"><div><p className="text-xs font-black uppercase tracking-wide text-red-600">New opportunity</p><h2 className="mt-1 text-2xl font-black text-stone-950">Start with fit, value and next action.</h2></div><button onClick={onClose} className="text-sm font-bold text-stone-400">Close</button></div><form onSubmit={submit} className="grid gap-4 md:grid-cols-2 lg:grid-cols-4"><select required name="company_id" className="form-input"><option value="">Choose company</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.company_name}</option>)}</select><input name="name" className="form-input" placeholder="Opportunity name (optional)" /><input name="annual_value" type="number" min="0" className="form-input" placeholder="Annual value (£)" /><input name="number_of_users" type="number" min="0" className="form-input" placeholder="Number of users" /><input name="source" className="form-input" placeholder="Lead source" /><input name="next_action" className="form-input lg:col-span-2" placeholder="Next action" /><input name="next_action_due" type="date" className="form-input" /><div className="flex items-center justify-end gap-3 md:col-span-2 lg:col-span-4">{error ? <p className="mr-auto text-xs font-bold text-red-600">{error}</p> : null}<button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-bold text-stone-500">Cancel</button><button disabled={saving} className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-black text-white">{saving ? 'Saving...' : 'Create opportunity'}</button></div></form></section>
}
function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="min-w-0 bg-white px-4 py-3">
    <p className="text-xs font-bold text-stone-600">{label}</p>
    <p className="mt-0.5 wrap-anywhere text-xl font-black tabular-nums text-stone-950 sm:text-2xl">{value}</p>
  </div>
}
