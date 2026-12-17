import { useEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { money, newLine } from '@/lib/quoteBuilder'
import { pricesOf, priceError, type PriceItem, type Prices } from '@/lib/priceList'
import { Compare, field, label, primary, secondary, type Sources } from '../builder/Assist'

export default function ProductEditor({ product, editable, sources, saved, close }: {
  product: PriceItem; editable: boolean; sources: Sources; saved: (product: PriceItem) => void; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [prices, setPrices] = useState(() => pricesOf(product))
  const [sku, setSku] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState(false)
  const changed = JSON.stringify(prices) !== JSON.stringify(pricesOf(product))
  const { cost, sell, multiplier } = prices
  const calculated = cost === null || multiplier === null ? null : Number((cost * multiplier).toFixed(6))
  const profit = cost === null || sell === null ? null : Number((sell - cost).toFixed(6))
  const margin = profit !== null && sell !== null && sell > 0 ? (profit / sell * 100).toFixed(1) + '%' : '—'
  const problem = priceError(prices, product.sell !== null && product.sell < 0)

  useEffect(() => {
    const current = dialog.current!
    current.showModal()
    return () => current.close()
  }, [])

  function dismiss() {
    if (!busy && (!changed || window.confirm('Discard unsaved price changes?'))) close()
  }

  function change(patch: Partial<Prices>) {
    setPrices(previous => ({ ...previous, ...patch }))
    setMessage('')
  }

  async function save(check: boolean) {
    if (busy || !editable || problem || conflict) return
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/quotes/prices', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: product.id, revision: product.revision, check, prices }),
      })
      const result = await response.json()
      if (response.status === 409) setConflict(true)
      if (!response.ok) { setMessage(result.error || 'Could not save this price.'); return }
      saved(result.product)
    } catch {
      setMessage('Could not confirm the save. Refresh the list before retrying.')
    } finally { setBusy(false) }
  }

  function input(key: Exclude<keyof Prices, 'term'>, title: string) {
    return <label className={label}>{title}
      <input type="number" step="any" className={field} value={prices[key] ?? ''} placeholder="Not set"
        onChange={e => change({ [key]: e.target.value === '' ? null : Number(e.target.value) })} />
    </label>
  }

  return <dialog ref={dialog} aria-labelledby="price-title" onCancel={e => { e.preventDefault(); dismiss() }}
    className="m-auto max-h-[92dvh] w-[min(40rem,95vw)] overflow-y-auto rounded-2xl bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/45">
    <div className="flex items-start justify-between gap-4 border-b border-stone-200 p-5">
      <div>
        <p className="text-xs font-bold tracking-wider text-red-700 uppercase">{editable ? 'Edit price' : 'Price details'} · Products row {product.source}</p>
        <h2 className="mt-1 text-xl font-black" id="price-title">{product.name}</h2>
        <p className="mt-1 text-xs text-stone-500">{product.checked ? 'Last checked ' + product.checked : 'No check date'}
          {product.changedAt && ' · Last saved ' + new Date(product.changedAt).toLocaleString('en-GB', { timeZone: 'Europe/London' })}</p>
      </div>
      <button aria-label="Close price details" disabled={busy} className="rounded-lg p-1 hover:bg-stone-100" onClick={dismiss}><X size={20} /></button>
    </div>
    <div className="grid gap-4 p-5">
      {product.review && <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800">{product.review}</p>}
      {product.bundle && <p className="text-sm text-stone-600">{product.bundle}</p>}
      <fieldset disabled={!editable || busy || conflict} className="grid min-w-0 grid-cols-2 gap-3">
        {input('cost', 'Unit cost (£)')}
        {input('sell', 'Unit sell (£)')}
        {input('multiplier', 'Uplift multiplier')}
        {input('offer', '36-month offer (£)')}
        <label className={label + ' col-span-full'}>Billing
          <select className={field} value={prices.term} onChange={e => change({ term: Number(e.target.value) })}>
            <option value={1}>One-off</option>
            {[12, 24, 36].map(term => <option key={term} value={term}>Monthly · {term} months</option>)}
          </select>
        </label>
        {editable && calculated !== null && multiplier !== 0 && <button className={secondary + ' col-span-full'} onClick={() => change({ sell: calculated })}>
          Use cost × uplift as selling price · {money(calculated)}
        </button>}
      </fieldset>
      <div className="grid grid-cols-2 gap-4 rounded-xl bg-stone-50 p-4 text-sm">
        <p>Unit profit<strong className={'mt-1 block text-lg ' + (profit !== null && profit < 0 ? 'text-red-700' : '')}>{profit === null ? '—' : money(profit)}</strong></p>
        <p>Gross margin<strong className="mt-1 block text-lg">{margin}</strong></p>
      </div>
      {editable && (sources.gateways.length > 0 || product.paxId) && <fieldset className="grid min-w-0 gap-2" disabled={busy || conflict}>
        {!!sources.gateways.length && <label className={label}>Supplier SKU for comparison
          <input maxLength={100} className={field} value={sku} onChange={e => setSku(e.target.value)} /></label>}
        <Compare key={JSON.stringify([sku, prices.term])} line={{ ...newLine(product), ...prices, sku }}
          product={product} sources={sources} update={patch => change({ cost: patch.cost ?? null })} />
      </fieldset>}
      {editable && <p className="text-xs leading-5 text-stone-600">New quote lines use the saved rates. Existing drafts and issued quotes keep their prices. Saving without a check clears the previous check date.</p>}
      {(message || problem) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{message || problem}</p>}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 p-4">
      <button disabled={busy} className={secondary} onClick={dismiss}>{editable ? 'Cancel' : 'Close'}</button>
      {conflict ? <button className={primary} onClick={() => window.location.reload()}>Refresh list</button> : editable && <>
        <button className={secondary} disabled={busy || !changed || !!problem} onClick={() => save(false)}>Save changes</button>
        <button className={primary} disabled={busy || !!problem} onClick={() => save(true)}><Check size={16} />
          {busy ? 'Saving…' : changed ? 'Save & mark checked' : 'Mark checked today'}
        </button>
      </>}
    </div>
  </dialog>
}
