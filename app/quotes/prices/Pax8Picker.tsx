import { useState } from 'react'
import { Link2, Search, X } from 'lucide-react'
import type { PaxProduct } from '@/lib/quoteSuppliers'
import { field, label, secondary } from '../builder/Assist'

export default function Pax8Picker({ id, select }: {
  id: string | null; select: (product: PaxProduct | null) => void
}) {
  const [search, setSearch] = useState('')
  const [matches, setMatches] = useState<PaxProduct[]>([])
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function lookup() {
    if (busy || search.trim().length < 2) return
    setBusy(true)
    setMessage('')
    setMatches([])
    try {
      const response = await fetch('/api/quotes/prices/pax8', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ search }),
      })
      const data = await response.json()
      if (!response.ok) { setMessage(data.error || 'Could not search Pax8.'); return }
      setMatches(data.products)
      if (!data.products.length) setMessage('No matches. Try another name or SKU.')
    } catch {
      setMessage('Could not reach Pax8. Please try again.')
    } finally { setBusy(false) }
  }

  return <div className="grid gap-2">
    {id && <div className="flex items-center gap-2 text-xs">
      <Link2 size={16} className="shrink-0" />
      <span className="min-w-0 flex-1 wrap-anywhere">{selected || 'Linked Pax8 product'} · {id}</span>
      <button className="flex items-center gap-1 font-bold hover:text-red-700" onClick={() => {
        select(null); setSelected('')
      }}><X size={14} /> Unlink</button>
    </div>}
    <div className="flex items-end gap-2">
      <label className={label + ' flex-1'}>Search Pax8
        <input type="search" placeholder="Product name, SKU or ID" className={field} value={search} maxLength={100}
          disabled={busy} onChange={e => { setSearch(e.target.value); setMatches([]); setMessage('') }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void lookup() } }} />
      </label>
      <button className={secondary} onClick={lookup} disabled={busy || search.trim().length < 2}>
        <Search size={15} /> {busy ? 'Searching…' : 'Search'}
      </button>
    </div>
    {message && <p role="status" className="text-xs text-stone-600">{message}</p>}
    {matches.length > 0 && <div className="max-h-52 overflow-auto rounded-xl border border-stone-200 bg-white">
      {matches.map(item => <button key={item.id} className="flex w-full items-center justify-between gap-3 border-b border-stone-100 p-3 text-left last:border-0 hover:bg-stone-50"
        onClick={() => { select(item); setSelected(item.name); setMatches([]); setSearch('') }}>
        <span className="grid min-w-0 gap-1 wrap-anywhere text-sm font-bold">{item.name}
          <small className="font-normal text-stone-600">{[item.vendorName, item.sku, item.vendorSku].filter(Boolean).join(' · ') || item.id}</small>
        </span>
        <span className="text-xs font-bold text-red-700">Link</span>
      </button>)}
    </div>}
  </div>
}
