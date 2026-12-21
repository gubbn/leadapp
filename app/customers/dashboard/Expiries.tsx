'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, CalendarClock } from 'lucide-react'
import { formatShortDate } from '@/lib/crm'
import type { CustomerExpiry } from '@/lib/customerRevenue'
import { daysFromToday, isInWarrantyWindow, type WarrantyWindow } from '@/lib/warrantyImportHelpers'

const ranges = [
  ['week', 'This week'], ['30', 'Next 30 days'], ['60', 'Next 60 days'], ['90', 'Next 90 days'],
  ['all', 'All upcoming'], ['overdue', 'Expired'],
] as const

export default function Expiries({ rows, today }: { rows: CustomerExpiry[]; today: string }) {
  const [range, setRange] = useState<WarrantyWindow>('90')
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()
  const visible = rows.filter(row => (range === 'all' ? row.end >= today : isInWarrantyWindow(row.end, range, today)) &&
    (row.company + ' ' + row.name).toLowerCase().includes(term))
  if (range === 'overdue') visible.reverse()

  return <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm" aria-labelledby="renewals-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="renewals-title" className="flex items-center gap-2 text-xl font-black tracking-tight">
          <CalendarClock size={20} aria-hidden /> Contracts, services &amp; support
        </h2>
        <p className="mt-1 text-sm text-stone-600" role="status">{visible.length} {visible.length === 1 ? 'expiry' : 'expiries'} · As of {formatShortDate(today)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="grid gap-1 text-xs font-bold text-stone-600">Search
          <input className="form-input" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Customer or item" />
        </label>
        <label className="grid gap-1 text-xs font-bold text-stone-600">Expiry period
          <select value={range} onChange={e => setRange(e.target.value as WarrantyWindow)} className="form-input">
            {ranges.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
    </div>
    {visible.length ? <ul className="mt-4 max-h-[28rem] divide-y divide-stone-100 overflow-y-auto border-y border-stone-100">
      {visible.map(row => {
        const days = daysFromToday(row.end, today)
        const label = days < 0 ? 'Expired' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'In ' + days + ' days'
        return <li key={row.companyId + ':' + (row.itemId ?? 'contract')}>
          <Link href={'/companies/' + row.companyId + (row.itemId ? '?item=' + row.itemId + '#revenue' : '#company-details')}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-2 py-3 text-sm hover:bg-stone-50 hover:text-red-700 md:grid-cols-[1fr_1fr_8rem_8rem_auto]">
            <strong className="wrap-anywhere">{row.company}</strong>
            <span className="col-start-1 row-start-2 wrap-anywhere text-stone-600 md:col-auto md:row-auto">{row.name}</span>
            <time dateTime={row.end} className="text-right font-semibold">{formatShortDate(row.end)}</time>
            <span className={'justify-self-end rounded-full px-2.5 py-1 text-xs font-bold ' + (days <= 7
              ? 'bg-red-50 text-red-800' : days <= 30 ? 'bg-amber-50 text-amber-800' : 'bg-stone-100 text-stone-700')}>{label}</span>
            <ArrowUpRight size={16} className="hidden text-stone-400 md:block" aria-hidden />
          </Link>
        </li>
      })}
    </ul> : <p className="mt-4 rounded-xl bg-stone-50 p-5 text-sm text-stone-600">{term ? 'No matching expiries for this period.' : 'No recorded expiries for this period.'}</p>}
    <p className="mt-4 text-xs leading-5 text-stone-600">Set the contract end date in Edit details on a customer profile. Add service, product and support end dates under Revenue &amp; margins.</p>
  </section>
}
