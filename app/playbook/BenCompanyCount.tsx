import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronRight, ExternalLink } from 'lucide-react'
import { leadTag, loadBenCompaniesForMonth, type Lead } from '@/lib/dailyLeads'
import { supabase } from '@/lib/supabaseClient'
import type { StrategyPeriod } from './StrategyPeriod'

const addedAt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})

type Props = {
  period: StrategyPeriod
  month: StrategyPeriod['month']
  compact?: boolean
}

export default function BenCompanyCount({ period, month, compact }: Props) {
  const [open, setOpen] = useState(false)
  const count = period.counts[month.key]
  const available = count !== undefined
  const value = available ? count.toLocaleString('en-GB') : period.leadStatus === 'loading' && month.key <= period.today ? '…' : '—'

  return (
    <>
      <button type="button" disabled={!available} aria-haspopup="dialog"
        aria-label={`${leadTag} companies added in ${month.label} · ${value}`}
        onClick={() => setOpen(true)}
        className={`group flex items-center gap-1 rounded-xl py-2 tabular-nums focus-visible:outline-2 focus-visible:outline-emerald-700 ${compact
          ? 'px-2 font-bold text-emerald-800 enabled:hover:bg-emerald-50 disabled:text-stone-600'
          : 'w-full justify-between bg-emerald-50 pr-9 text-left text-emerald-800 enabled:hover:bg-emerald-100'}`}>
        {!compact && <span>{leadTag} companies added <span className="text-[10px] uppercase">Live CRM</span></span>}
        <span className="flex items-center gap-1 font-black">
          <span className="underline-offset-2 group-enabled:underline">{value}</span>
          <ChevronRight aria-hidden="true" className="size-4 group-disabled:invisible" />
        </span>
      </button>
      {open && <CompanyDialog key={month.key} month={month} onCount={period.updateLeadCount} onClose={() => setOpen(false)} />}
    </>
  )
}

function CompanyDialog({ month, onCount, onClose }: {
  month: Props['month']
  onCount: StrategyPeriod['updateLeadCount']
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [leads, setLeads] = useState<Lead[] | null>()
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    const controller = new AbortController()
    const { signal } = controller
    loadBenCompaniesForMonth(supabase, month.key, signal).then(result => {
      if (signal.aborted) return
      setLeads(result)
      onCount(month.key, result.length)
    }, () => { if (!signal.aborted) setLeads(null) })
    return () => controller.abort()
  }, [month.key, onCount, revision])

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby={heading}
      className="m-auto w-[min(38rem,94vw)] rounded-2xl bg-white text-left text-sm font-normal text-stone-950 shadow-xl backdrop:bg-black/40">
      <div className="flex items-start justify-between gap-3 border-b border-stone-200 p-5">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-emerald-800">{month.label}</p>
          <h2 id={heading} className="mt-1 text-xl font-black">{leadTag} companies added<span className="sr-only"> in {month.label}</span></h2>
          {leads && leads.length > 0 && (
            <p role="status" className="mt-1 text-xs text-stone-600">
              {leads.length.toLocaleString('en-GB')} {leads.length === 1 ? 'company' : 'companies'} · Newest first · UK time
            </p>
          )}
        </div>
        <button type="button" className="rounded-lg px-3 py-2 font-bold text-stone-600 hover:bg-stone-100"
          onClick={() => dialog.current?.close()}>Close</button>
      </div>
      {leads === undefined ? <p role="status" className="p-5">Loading companies…</p>
        : leads === null ? <p role="alert" className="p-5 text-red-700">
          Could not load companies.{' '}
          <button type="button" className="font-bold underline"
            onClick={() => { setLeads(undefined); setRevision(value => value + 1) }}>Try again</button>
        </p>
          : !leads.length ? <p className="p-5 text-stone-600">No companies tagged {leadTag} were added in {month.label}.</p>
            : <ul className="max-h-[60dvh] divide-y divide-stone-100 overflow-y-auto overscroll-contain">
              {leads.map(lead => (
                <li key={lead.id}>
                  <Link href={`/companies/${lead.id}`} prefetch={false} target="_blank" rel="noopener noreferrer"
                    className="group flex items-center gap-3 px-5 py-3 hover:bg-emerald-50 focus-visible:outline-offset-[-3px]">
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      <span className="font-bold text-emerald-900 group-hover:underline">{lead.name}</span>
                      {lead.location && <span className="block text-xs text-stone-600">{lead.location}</span>}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </span>
                    <time dateTime={lead.createdAt} className="shrink-0 text-xs text-stone-600 tabular-nums">
                      {addedAt.format(new Date(lead.createdAt))}
                    </time>
                    <ExternalLink aria-hidden="true" className="size-4 shrink-0 text-emerald-800" />
                  </Link>
                </li>
              ))}
            </ul>}
    </dialog>
  )
}
