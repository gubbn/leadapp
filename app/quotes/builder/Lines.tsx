import { useState } from 'react'
import { ChevronDown, ChevronUp, Plus, Search, Trash2 } from 'lucide-react'
import { money, newLine, stale, unitPrice, type Catalogue, type Line, type Product } from '@/lib/quoteBuilder'
import { formatProfitMargin } from '@/lib/quoteActions'
import { Compare, field, label, secondary, type Sources } from './Assist'

export function Picker({ catalogue, add, internal }: { catalogue: Catalogue; add: (line: Line) => void; internal: boolean }) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const { products, rates } = catalogue
  const results = products.filter(p => search.toLowerCase().trim().split(/\s+/).every(word => p.name.toLowerCase().includes(word)))
    .sort((a, b) => a.name.localeCompare(b.name))
  function choose(line: Line) {
    add(line)
    setSearch('')
    setOpen(false)
  }
  const quick: [string, string, number | null][] = [
    ['Hardware', '', null], ['PC install', 'PC installation per device', rates.device],
    ['Network install', 'Network installation per day', rates.day], ['Freight', 'Freight', null],
  ]
  return <div className="grid gap-3">
    <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <Search aria-hidden size={18} className="absolute left-3 top-3.5 text-stone-500" />
      <input type="search" aria-label="Search products" className="form-input pl-10!" value={search}
        placeholder={`Search ${products.length} products and services`} onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)} onKeyDown={e => {
          if (e.key === 'Escape') setOpen(false)
          if (e.key === 'Enter' && results.length && open) { e.preventDefault(); choose(newLine(results[0])) }
        }} onChange={e => { setSearch(e.target.value); setOpen(true) }} />
      {open && <div className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-stone-200 bg-white p-1 shadow-xl">
        {results.map(p => <button key={p.id} onClick={() => choose(newLine(p))} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-stone-100">
          <span>{p.name} {!p.agent && <small className="text-amber-800">· Manual review</small>}</span>
          <strong className="shrink-0">{p.sell === null ? 'Check price' : money(p.sell) + (p.term === 1 ? '' : '/mo')}</strong>
        </button>)}
        {!results.length && <p className="p-3 text-sm">No matches. Add a custom line below.</p>}
      </div>}
    </div>
    <div className="flex flex-wrap gap-2">
      {quick.map(([title, name, sell]) => <button key={title} className={secondary} onClick={() => choose({
        ...newLine(), name, sell, pricing: internal && sell === null ? 'uplift' : 'fixed', multiplier: internal ? rates.multiplier : null,
      })}><Plus size={14} /> {title}</button>)}
      <button className={secondary} onClick={() => choose({ ...newLine(), pricing: 'fixed' })}><Plus size={14} /> Custom line</button>
    </div>
  </div>
}

export function numeric(value: string) { return value === '' ? null : Number(value) }

export function EditLine({ line, net, profit, product, sources, today, update, remove, internal }: {
  line: Line; net: number | null; profit: number | null; product?: Product; sources: Sources; today: string; internal: boolean
  update: (changes: Partial<Line>) => void; remove: () => void
}) {
  const [open, setOpen] = useState(!product?.agent || line.sell === null || Boolean(product.review))
  const price = unitPrice(line)
  const resetSupplier = line.supplier ? { supplier: '', stock: '', checked: null, cost: null } : {}
  return <article className="rounded-xl border border-stone-200 bg-white">
    <div className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full min-w-0 items-center gap-2 text-left sm:flex-1">
        {open ? <ChevronUp size={17} className="shrink-0" /> : <ChevronDown size={17} className="shrink-0" />}
        <span className="min-w-0">
          <strong className="block wrap-anywhere text-sm">{line.name || 'New item'}</strong>
          <span className="text-xs text-stone-600">{line.term === 1 ? 'One-off' : 'Monthly · ' + line.term + ' months'}
            {price !== null ? ' · ' + money(price) + ' each' : ' · Enter price'}</span>
          {stale(line.checked, today) && <span className="ml-2 inline-block rounded bg-amber-50 px-1.5 text-xs font-semibold text-amber-800">Check price</span>}
          {line.offer !== null && <span className="ml-2 inline-block text-xs font-bold text-emerald-700">
            {line.pricing === 'offer' ? '36-month offer applied' : '36-month offer available'}
          </span>}
        </span>
      </button>
      <label className="flex items-center gap-2 text-xs font-bold text-stone-500">Qty
        <input className={field + ' w-20!'} type="number" min="1" max="100000" value={line.quantity || ''}
          onChange={e => update({ quantity: Number(e.target.value), ...resetSupplier })} /></label>
      <strong className="ml-auto min-w-20 text-right tabular-nums">{net === null ? '—' : money(net / 100)}</strong>
      <button aria-label={'Remove ' + (line.name || 'line')} onClick={remove} className="rounded-lg p-2 text-stone-500 hover:bg-red-50 hover:text-red-700"><Trash2 size={16} /></button>
    </div>
    {open && <div className="grid gap-4 rounded-b-xl border-t border-stone-200 bg-stone-50 p-4">
      {internal && product && <div className="space-y-1 text-xs text-stone-600">
        <p>{product.source ? 'Products row ' + product.source : 'Compass price list'} · {product.checked ? 'Catalogue checked ' + product.checked : 'No catalogue check date'}
          {product.sell !== null && ' · List ' + money(product.sell)}</p>
        {product.bundle && <p>Includes / internal notes · {product.bundle}</p>}
        {!product.agent && <p className="font-bold text-amber-800">Restricted product. Confirm customer eligibility.</p>}
        {product.review && <p className="font-bold text-amber-800">{product.review}</p>}
      </div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className={label + ' col-span-2'}>Customer description
          <input className={field} maxLength={200} value={line.name} onChange={e => update({ name: e.target.value })} /></label>
        <label className={label}>Billing
          <select className={field} value={line.term} onChange={e => update({ term: Number(e.target.value), ...resetSupplier, pricing: line.pricing === 'offer' ? 'fixed' : line.pricing })}>
            <option value={1}>One-off</option>{[12, 24, 36].map(t => <option key={t} value={t}>Monthly · {t} mo</option>)}
          </select></label>
        <label className={label}>Price method
          <select className={field} value={line.pricing} onChange={e => {
            const pricing = e.target.value as Line['pricing']
            const term = pricing === 'offer' && line.term !== 1 ? 36 : line.term
            update({ pricing, term, ...(term !== line.term ? resetSupplier : {}) })
          }}>
            <option value="fixed">Fixed price</option>{internal && <option value="uplift">Cost × uplift</option>}
            {line.offer !== null && <option value="offer">36 mo · {money(line.offer)}</option>}
          </select></label>
        {internal && <><label className={label}>Unit cost (£)
          <input className={field} type="number" min="0" step="any" placeholder="Unknown" value={line.cost ?? ''}
            onChange={e => update({ cost: numeric(e.target.value), supplier: '', checked: null })} /></label>
        <label className={label}>Uplift multiplier
          <input className={field} type="number" min="0" step="any" disabled={line.pricing !== 'uplift'} value={line.pricing === 'uplift' ? line.multiplier ?? '' : ''}
            placeholder="—" onChange={e => update({ multiplier: numeric(e.target.value) })} /></label></>}
        <label className={label}>Unit sell (£)
          <input className={field} type="number" step="any" readOnly={line.pricing !== 'fixed'} value={price ?? ''}
            onChange={e => update({ sell: numeric(e.target.value), checked: null })} /></label>
        {internal && <><div className={label}>Line profit / margin
          <span className="py-2 text-sm">{profit === null ? 'Unknown' : money(profit / 100)} · {formatProfitMargin(profit, net)}</span>
        </div>
        <label className={label}>Supplier SKU
          <input className={field} maxLength={100} value={line.sku} onChange={e => update({ sku: e.target.value, ...resetSupplier })} /></label>
        <label className={label}>Stock
          <input className={field} maxLength={80} value={line.stock} onChange={e => update({ stock: e.target.value })} /></label></>}
        <label className={label + ' col-span-2'}>Customer note
          <input className={field} maxLength={500} value={line.note} onChange={e => update({ note: e.target.value })} /></label>
      </div>
      {internal && <Compare key={JSON.stringify([line.quantity, line.sku, line.term])} {...{ line, product, sources, update }} />}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>{line.supplier || 'Manual price check'} · {line.checked || 'Unchecked'}</span>
        <button className="font-bold text-red-700" onClick={() => update({ checked: today })}>Mark checked today</button>
      </div>
    </div>}
  </article>
}
