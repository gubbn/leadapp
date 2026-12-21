'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight } from 'lucide-react'
import { formatCurrency } from '@/lib/crm'
import { sortCustomerSummaries, type CustomerSummary, type SummaryColumn } from '@/lib/customerRevenue'

const columns: { field: SummaryColumn; label: string }[] = [
  { field: 'name', label: 'Customer' },
  { field: 'cost', label: 'Spend' },
  { field: 'charge', label: 'Charges' },
  { field: 'profit', label: 'Gross profit' },
  { field: 'margin', label: 'Margin' },
]
const money = (pence: number) => formatCurrency(pence / 100, 2)

export default function CustomerBreakdown({ rows, month }: { rows: CustomerSummary[]; month: string }) {
  const [sort, setSort] = useState<{ field: SummaryColumn; descending: boolean }>({ field: 'profit', descending: true })
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()
  const visible = sortCustomerSummaries(rows.filter(row => row.name.toLowerCase().includes(term)), sort.field, sort.descending)
  const period = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(month + '-01T00:00:00Z'))

  function orderBy(field: SummaryColumn) {
    setSort(current => ({ field, descending: current.field === field ? !current.descending : field !== 'name' }))
  }

  return <section aria-labelledby="breakdown-heading" className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="breakdown-heading" className="text-xl font-black tracking-tight">Customer breakdown</h2>
        <p className="mt-1 text-sm text-stone-600">{period} · Excluding VAT</p>
      </div>
      <label className="grid gap-1 text-xs font-bold text-stone-600">Find a customer
        <input type="search" value={search} onChange={event => setSearch(event.target.value)} className="form-input" placeholder="Customer name" />
      </label>
    </div>
    {visible.length ? <>
      <div className="mt-4 max-h-[28rem] overflow-auto rounded-xl border border-stone-200">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums" aria-labelledby="breakdown-heading">
          <thead className="sticky top-0 z-10 bg-stone-100 text-xs text-stone-700">
            <tr>{columns.map(({ field, label }) => {
              const active = sort.field === field
              const Icon = !active ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp
              return <th key={field} scope="col" aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => orderBy(field)}
                  className={'flex w-full items-center gap-1.5 p-3 font-bold hover:bg-stone-200 ' +
                    (field === 'name' ? 'justify-start ' : 'justify-end ') + (active ? 'text-red-700' : '')}>
                  {label}<Icon size={14} aria-hidden />
                </button>
              </th>
            })}</tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {visible.map(row => {
              const colour = row.profit === null || !row.billed ? 'text-stone-500' :
                row.profit < 0 ? 'text-red-700' : row.profit > 0 ? 'text-emerald-800' : ''
              return <tr key={row.id} className={row.billed ? 'hover:bg-stone-50' : 'bg-stone-50 text-stone-500'}>
                <th scope="row" className="min-w-44 max-w-80 whitespace-normal p-3 text-left">
                  <Link href={'/companies/' + row.id + '?month=' + month + '#revenue'} className="wrap-anywhere font-bold hover:text-red-700 hover:underline">
                    {row.name} <ArrowUpRight size={14} className="inline text-stone-400" aria-hidden />
                  </Link>
                  {!row.billed && <span className="block text-xs font-normal">No billing this month</span>}
                </th>
                <td className="p-3">{row.cost === null ? <span className="font-semibold text-amber-800">Cost needed</span> : money(row.cost)}</td>
                <td className="p-3">{money(row.charge)}</td>
                <td className={'p-3 font-bold ' + colour}>{row.profit === null ? '—' : money(row.profit)}</td>
                <td className={'p-3 font-semibold ' + colour}>{row.margin}</td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-5 text-stone-600">Select a column heading to sort, or a customer to see their entries for {period}.</p>
    </> : <p role="status" className="mt-4 rounded-xl bg-stone-50 p-4 text-sm text-stone-600">
      {term ? 'No customers match this search.' : 'No customers to show yet.'}
    </p>}
  </section>
}
