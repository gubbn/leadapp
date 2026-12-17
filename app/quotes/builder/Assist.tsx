import { useState } from 'react'
import { Check, RefreshCw } from 'lucide-react'
import { money, type Product, type Line } from '@/lib/quoteBuilder'
import type { SupplierResult } from '@/lib/quoteSuppliers'

export const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-bold text-stone-800 shadow-sm hover:border-stone-400 disabled:opacity-50'
export const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50'
export const label = 'grid min-w-0 content-start gap-1.5 text-xs font-bold text-stone-600'
export const field = 'w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm font-medium text-stone-900'

async function request(body: object) {
  const response = await fetch('/api/quotes/builder', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Request failed. Please retry.')
  return data
}

export type Sources = { pax: boolean; gateways: string[]; warning: string }

export function Compare({ line, update, sources, product, previewPaxId }: {
  line: Line; update: (changes: Partial<Line>) => void; sources: Sources; product?: Product
  previewPaxId?: string | null
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<{ results: SupplierResult[]; checked: string } | null>(null)
  const pax = product?.paxId && sources.pax
  const available = pax || (sources.gateways.length && line.sku.trim())
  async function compare() {
    setBusy(true)
    setResult(null)
    setMessage('')
    try {
      setResult(await request({ action: 'compare', sku: line.sku, productId: line.productId, quantity: line.quantity, term: line.term, previewPaxId }))
    } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
  }
  return <div className="grid gap-2 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <button className={secondary} disabled={busy || !available} onClick={compare}><RefreshCw size={14} /> {busy ? 'Checking…' : 'Compare suppliers'}</button>
      <span className="text-xs text-stone-600">{pax ? 'Pax8 linked' : product?.paxId ? 'Pax8 mapped · credentials required' : ''}
        {sources.gateways.length ? ' · Enter SKU for ' + sources.gateways.join(', ') : !product?.paxId ? 'No matching API configured. Enter a cost manually.' : ''}</span>
    </div>
    {sources.warning && <p className="text-amber-800">{sources.warning}</p>}
    {message && <p role="alert" className="text-red-700">{message}</p>}
    {result && <div className="grid gap-2 rounded-lg border border-stone-200 bg-white p-3">
      <p className="text-xs text-stone-500">Checked {new Date(result.checked).toLocaleString('en-GB')} · unit costs ex VAT</p>
      {result.results.map(({ name, warning, rates }, i) => <div key={i} className="grid gap-2">
        {warning && <p>{name} · {warning}</p>}
        {rates.map((rate, j) => <div className="flex flex-wrap items-center justify-between gap-2" key={j}>
          <p>{name} · {rate.detail} {rate.stock} · <strong>{money(rate.cost)}</strong>
            {line.cost !== null && <span> ({money(Number((rate.cost - line.cost).toFixed(6)))} difference)</span>}</p>
          <button className={secondary} onClick={() => {
            update({ supplier: name, cost: rate.cost, stock: rate.stock, checked: result.checked.slice(0, 10) })
            setResult(null)
          }}><Check size={15} /> Use cost{line.pricing === 'uplift' ? ' & reprice' : ''}</button>
        </div>)}
      </div>)}
    </div>}
  </div>
}
