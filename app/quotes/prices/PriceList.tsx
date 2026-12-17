'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, ChevronRight, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { money, stale } from '@/lib/quoteBuilder'
import { blankProduct, type PriceItem } from '@/lib/priceList'
import { field, primary, type Sources } from '../builder/Assist'
import ProductEditor from './ProductEditor'

function display(value: number | null) { return value === null ? '—' : money(value) }
const problems = (p: PriceItem) => p.sell === null || Boolean(p.review)
const belowCost = (p: PriceItem) => p.cost !== null && p.sell !== null && p.sell >= 0 && p.sell < p.cost
const ukDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })

function CheckStatus({ product: p, today }: { product: PriceItem; today: string }) {
  const due = stale(p.checked, today)
  const tone = problems(p) || belowCost(p) ? 'bg-red-50 text-red-700' : due ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'
  const text = p.sell === null ? 'Missing price' : p.review ? 'Review' : belowCost(p) ? 'Below cost' : due ? 'Check due' : 'Checked'
  return <div className="grid justify-items-start gap-1">
    <span className={'rounded-md px-2 py-0.5 text-xs font-bold ' + tone}>{text}</span>
    <span className="text-xs text-stone-500">{p.checked ? ukDate.format(new Date(p.checked)) : 'No check date'}</span>
  </div>
}

const columns = { name: 'Product', term: 'Billing', cost: 'Unit cost', multiplier: 'Uplift', sell: 'Unit sell', offer: '36-month offer', checked: 'Price check' }
type Sort = keyof typeof columns

export default function PriceList({ initial, editable, canDelete, today, sources }: {
  initial: PriceItem[]; editable: boolean; canDelete: boolean; today: string; sources: Sources
}) {
  const [entries, setEntries] = useState(initial)
  const products = entries.filter(p => !p.deleted)
  const deleted = canDelete ? entries.filter(p => p.deleted).sort((a, b) => (b.changedAt ?? '').localeCompare(a.changedAt ?? '')) : []
  const [search, setSearch] = useState('')
  const [billing, setBilling] = useState('')
  const [filter, setFilter] = useState('All products')
  const [sort, setSort] = useState<Sort>('name')
  const [ascending, setAscending] = useState(true)
  const [selected, setSelected] = useState<PriceItem | null>(null)
  const [notice, setNotice] = useState('')
  const groups = [
    { name: 'All products', test: () => true },
    { name: 'Check due', test: (p: PriceItem) => stale(p.checked, today) },
    { name: 'Needs review', test: problems },
    { name: 'Missing cost', test: (p: PriceItem) => p.cost === null },
    { name: 'Below cost', test: belowCost },
  ]
  const words = search.toLowerCase().trim().split(/\s+/)
  const rows = products.filter(groups.find(g => g.name === filter)!.test)
    .filter(p => (!billing || p.term === Number(billing)) && words.every(word =>
      [p.name, p.bundle, p.source || 'Compass', p.paxId ? 'Pax8 ' + p.paxId : ''].join(' ').toLowerCase().includes(word)))
    .sort((a, b) => {
      const x = a[sort], y = b[sort]
      const result = x === y ? 0 : x === null ? -1 : y === null ? 1 : typeof x === 'string' ? x.localeCompare(String(y), 'en-GB') : x - Number(y)
      return (ascending ? result : -result) || a.name.localeCompare(b.name)
    })

  return <div className="mx-auto max-w-[90rem] px-4 py-7 sm:px-7">
    <Link href="/quotes/builder" className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-600"><ArrowLeft size={15} /> Quote builder</Link>
    <div className="mb-6 mt-3 flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-4xl font-black tracking-tight">Price list</h1>
        <p className="mt-2 text-sm text-stone-600">GBP per unit, excluding VAT. Prices are due for review after 90 days.</p></div>
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-2 text-sm font-bold">
          <ShieldCheck size={16} /> {canDelete ? 'Administrator' : editable ? 'Editor' : 'View only'}</span>
        {editable && <button className={primary} onClick={() => { setNotice(''); setSelected(blankProduct()) }}>
          <Plus size={17} /> Add product
        </button>}
      </div>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-3">
      {groups.map(g => <button key={g.name} onClick={() => setFilter(g.name)} aria-pressed={filter === g.name}
        className={'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-bold transition ' +
          (g.name === filter ? 'border-[#1c211f] bg-[#1c211f] text-white' : 'border-stone-200 bg-white hover:border-red-400')}>
        {g.name}<span className="text-xl font-black tabular-nums">{products.filter(g.test).length}</span>
      </button>)}
    </div>
    {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">{notice}</p>}
    {deleted.length > 0 && <details className="mt-4 rounded-xl border border-stone-200 bg-white text-sm">
      <summary className="cursor-pointer px-4 py-3 font-bold">
        <Trash2 className="mx-1 inline" size={15} /> Deleted products ({deleted.length})
      </summary>
      <div className="max-h-64 divide-y divide-stone-100 overflow-y-auto border-t border-stone-200">
        {deleted.map(p => <button key={p.id} onClick={() => { setNotice(''); setSelected(p) }}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-stone-50">
          <span className="min-w-0 wrap-anywhere font-bold">{p.name}
            <span className="block text-xs font-normal text-stone-500">
              {p.changedAt && 'Deleted ' + ukDate.format(new Date(p.changedAt))}{!p.agent && ' · Restricted'}
            </span>
          </span>
          <span className="shrink-0 font-bold text-red-700">Review &amp; restore</span>
        </button>)}
      </div>
    </details>}
    <section className="mt-5 rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
        <div className="relative w-full sm:max-w-md sm:flex-1">
          <Search size={17} className="absolute left-3 top-3 text-stone-500" />
          <input aria-label="Search price list" type="search" className={field + ' pl-10!'} value={search}
            placeholder="Search products, bundles or source rows" onChange={e => setSearch(e.target.value)} />
        </div>
        <select aria-label="Filter billing" className={field + ' w-auto!'} value={billing} onChange={e => setBilling(e.target.value)}>
          <option value="">All billing terms</option><option value="1">One-off</option>
          {[12, 24, 36].map(t => <option value={t} key={t}>{t} months</option>)}
        </select>
        <span className="ml-auto text-xs font-semibold text-stone-500">{rows.length} of {products.length} products</span>
      </div>
      <div className="overflow-x-auto rounded-b-2xl">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="border-y border-stone-200 bg-stone-50 text-xs text-stone-600"><tr>
            {(Object.keys(columns) as Sort[]).map(key => {
              const SortIcon = key !== sort ? ArrowUpDown : ascending ? ArrowUp : ArrowDown
              return <th key={key} className={'px-3 py-3 first:pl-5 ' + (key === 'name' || key === 'sell' || key === 'checked' ? '' : 'hidden lg:table-cell')}
                aria-sort={key === sort ? ascending ? 'ascending' : 'descending' : 'none'}>
                <button className="flex items-center gap-1 whitespace-nowrap font-bold" onClick={() => {
                  setAscending(key === sort ? !ascending : true); setSort(key)
                }}>{columns[key]}<SortIcon size={12} /></button>
              </th>
            })}
            <th className="hidden sm:table-cell"><span className="sr-only">Details</span></th>
          </tr></thead>
          <tbody>{rows.map(p => <tr key={p.id} onClick={() => { setNotice(''); setSelected(p) }}
            className="cursor-pointer border-b border-stone-100 last:border-0 hover:bg-stone-50 focus-within:bg-stone-50">
            <td className="max-w-sm py-3 pr-2 pl-3 sm:pl-5">
              <button className="text-left text-sm font-bold wrap-anywhere hover:text-red-700">{p.name}</button>
              <div className="mt-0.5 text-xs text-stone-500">
                <span className="lg:hidden">{p.term === 1 ? 'Once' : p.term + ' mo'} · {display(p.cost)} cost · </span>
                {p.source ? 'Row ' + p.source : 'Compass'}{p.paxId && ' · Pax8'}{!p.agent && ' · Restricted'}
              </div>
            </td>
            <td className="hidden px-3 lg:table-cell">{p.term === 1 ? 'One-off' : p.term + ' mo'}</td>
            <td className="hidden px-3 lg:table-cell">{display(p.cost)}</td>
            <td className="hidden px-3 lg:table-cell">{p.multiplier === null ? '—' : p.multiplier + '×'}</td>
            <td className="px-2 font-bold sm:px-3">{display(p.sell)}</td>
            <td className="hidden px-3 lg:table-cell">{display(p.offer)}</td>
            <td className="min-w-24 px-2 py-3 sm:px-3"><CheckStatus product={p} today={today} /></td>
            <td className="hidden pr-4 sm:table-cell"><ChevronRight size={17} className="text-stone-500" /></td>
          </tr>)}</tbody>
        </table>
      </div>
      {!rows.length && <div className="space-y-2 p-10 text-center text-sm text-stone-600">
        <p>{products.length ? 'No products match your filters.' : 'There are no active products.'}</p>
        {products.length > 0 && <button className="font-bold text-red-700" onClick={() => { setSearch(''); setBilling(''); setFilter('All products') }}>Clear filters</button>}
      </div>}
    </section>
    {selected && <ProductEditor product={selected} editable={editable && !selected.deleted} canDelete={canDelete} sources={sources}
      close={() => setSelected(null)} saved={updated => {
        if (!selected.id) {
          setEntries(current => [updated, ...current])
          setBilling('')
          setFilter('All products')
          setSearch(updated.name)
          setNotice(updated.name + ' added. ' + (updated.agent ? 'Available to all quote users.' : 'Restricted to pricing staff.'))
        } else {
          setEntries(current => current.map(item => item.id === updated.id ? updated : item))
          if (updated.deleted || selected.deleted) {
            setNotice(updated.name + (updated.deleted ? ' deleted. You can restore it from Deleted products.' : ' restored.'))
            setSearch(updated.deleted ? '' : updated.name)
            setBilling('')
            setFilter('All products')
          } else {
            setNotice(updated.name + (updated.checked ? ' saved and checked.' : ' saved. Price check pending.'))
          }
        }
        setSelected(null)
        if ('BroadcastChannel' in window) {
          const channel = new BroadcastChannel('compass-price-list')
          channel.postMessage('changed')
          channel.close()
        }
      }} />}
  </div>
}
