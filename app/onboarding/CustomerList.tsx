'use client'

import Link from 'next/link'
import { useState } from 'react'
import { CheckCircle2, ChevronRight, Search } from 'lucide-react'
import { formatShortDate } from '@/lib/crm'

export type Entry = { id: string; company_name: string; total: number; done: number; target: string; manualAt?: string }

export default function CustomerList({ entries, selected, today }: {
  entries: Entry[]; selected?: string; today: string
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All customers')
  const status = (c: Entry) => c.manualAt ? 'Complete' : !c.total ? 'To start' : c.total === c.done ? 'Complete' : 'In progress'
  const visible = entries.filter(c => (filter === 'All customers' || status(c) === filter)
    && c.company_name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <aside className="min-w-0 rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="space-y-3 border-b border-stone-200 p-4">
        <select aria-label="Filter customers by progress" className="w-full font-bold text-stone-900"
          value={filter} onChange={e => setFilter(e.target.value)}>
          {['All customers', 'In progress', 'To start', 'Complete'].map(label => (
            <option value={label} key={label}>{label} ({label === 'All customers' ? entries.length : entries.filter(c => status(c) === label).length})</option>
          ))}
        </select>
        <div className="relative">
          <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-stone-500" />
          <input type="search" aria-label="Search customers" value={query} onChange={e => setQuery(e.target.value)}
            className="form-input pl-9" placeholder="Search customers" />
        </div>
      </div>
      <nav aria-label="Customer checklists" className="max-h-40 overflow-y-auto rounded-b-2xl lg:max-h-[65vh]">
        {visible.map(c => (
          <Link key={c.id} href={`/onboarding?company=${c.id}`} prefetch={false} scroll={false}
            aria-current={selected === c.id ? 'page' : undefined}
            className={`flex items-center gap-2 border-b border-l-[3px] border-b-stone-100 px-4 py-3.5 last:border-b-0 ${selected === c.id ? 'border-l-red-600 bg-red-50' : 'border-l-transparent hover:bg-stone-50'}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-stone-950">{c.company_name}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-stone-600">
              {status(c) === 'To start' ? 'To start' : status(c) === 'Complete'
                  ? <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 size={13} /> Complete</span>
                  : <>{c.done}/{c.total} jobs · <span className={c.target < today ? 'font-bold text-red-700' : ''}>{c.target < today ? 'Overdue' : 'Due'} {formatShortDate(c.target)}</span></>}
              </p>
            </div>
            <ChevronRight size={16} className={selected === c.id ? 'text-red-600' : 'text-stone-400'} />
          </Link>
        ))}
        {!visible.length && <p className="p-5 text-sm text-stone-500">No matching customers.</p>}
      </nav>
    </aside>
  )
}
