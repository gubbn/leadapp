import { useEffect, useRef, useState } from 'react'
import { Check, RotateCcw, Trash2, X } from 'lucide-react'
import { money, newLine } from '@/lib/quoteBuilder'
import { cleanProductName, pricesOf, priceError, type PriceItem, type Prices } from '@/lib/priceList'
import { Compare, field, label, primary, secondary, type Sources } from '../builder/Assist'
import Pax8Picker from './Pax8Picker'

export default function ProductEditor({ product, editable, canDelete, sources, saved, close }: {
  product: PriceItem; editable: boolean; canDelete: boolean; sources: Sources; saved: (product: PriceItem) => void; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const creating = !product.id
  const custom = product.source === 0
  const [name, setName] = useState(product.name)
  const [restricted, setRestricted] = useState(!product.agent)
  const [paxId, setPaxId] = useState(product.paxId)
  const [prices, setPrices] = useState(() => pricesOf(product))
  const [sku, setSku] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState(false)
  const changed = name !== product.name || restricted !== (!product.agent) || paxId !== product.paxId ||
    JSON.stringify(prices) !== JSON.stringify(pricesOf(product))
  const { cost, sell, multiplier } = prices
  const calculated = cost === null || multiplier === null ? null : Number((cost * multiplier).toFixed(6))
  const profit = cost === null || sell === null ? null : Number((sell - cost).toFixed(6))
  const margin = profit !== null && sell !== null && sell > 0 ? (profit / sell * 100).toFixed(1) + '%' : '—'
  const problem = priceError(prices, product.sell !== null && product.sell < 0)
  const incomplete = !!problem || (creating && !cleanProductName(name))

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

  async function save(action: 'save' | 'check' | 'delete' | 'restore') {
    if (busy || conflict) return
    const changingStatus = action === 'delete' || action === 'restore'
    if (changingStatus) {
      if (!canDelete || creating) return
      if (action === 'delete' && !window.confirm(
        'Delete “' + product.name + '” from the price book?\n\n' +
        'It will be removed from new quotes. Saved drafts and issued quotes will stay unchanged.' +
        (changed ? '\n\nUnsaved edits will be discarded.' : '')
      )) return
    } else if (!editable || incomplete || product.deleted) return
    setBusy(true)
    setMessage('')
    try {
      const identity = { id: product.id, revision: product.revision }
      const response = await fetch('/api/quotes/prices', {
        method: action === 'delete' ? 'DELETE' : creating ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changingStatus ? { ...identity, action } : {
          ...(creating ? { name } : identity),
          ...(custom ? { restricted } : {}),
          ...(paxId !== product.paxId ? { paxId } : {}), check: action === 'check', prices,
        }),
      })
      const result = await response.json()
      if (response.status === 409 && !creating) setConflict(true)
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
        <p className="text-xs font-bold tracking-wider text-red-700 uppercase">
          {product.deleted ? 'Deleted product' : creating ? 'Price list' : editable ? 'Edit price' : 'Price details'} · {custom ? 'Compass' : 'Products row ' + product.source}</p>
        <h2 className="mt-1 text-xl font-black" id="price-title">{creating ? 'Add product' : product.name}</h2>
        {creating ? <p className="mt-1 text-xs text-stone-500">Enter unit prices in GBP excluding VAT.</p> :
          <p className="mt-1 text-xs text-stone-500">{product.checked ? 'Last checked ' + product.checked : 'No check date'}
            {product.changedAt && ' · Last saved ' + new Date(product.changedAt).toLocaleString('en-GB', { timeZone: 'Europe/London' })}</p>}
      </div>
      <button aria-label="Close price details" disabled={busy} className="rounded-lg p-1 hover:bg-stone-100" onClick={dismiss}><X size={20} /></button>
    </div>
    <div className="grid gap-4 p-5">
      {product.review && <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800">{product.review}</p>}
      {product.bundle && <p className="text-sm text-stone-600">{product.bundle}</p>}
      <fieldset disabled={!editable || busy || conflict} className="grid min-w-0 grid-cols-2 gap-3">
        {creating && <label className={label + ' col-span-full'}>Product or service name
          <input className={field} required maxLength={200} placeholder="Name shown on quotes" value={name}
            onChange={e => { setName(e.target.value); setMessage('') }} />
        </label>}
        {custom && !product.deleted && <label className="col-span-full flex items-start gap-2 rounded-xl bg-stone-50 p-3 text-sm">
          <input className="mt-1 accent-red-600" type="checkbox" checked={restricted}
            onChange={e => { setRestricted(e.target.checked); setMessage('') }} />
          <span><strong>Restrict to pricing staff</strong><span className="mt-0.5 block text-xs text-stone-600">
            {restricted ? 'Only staff with price list access can quote this item.' : 'All quote users can select this item. Costs and margins stay private.'}
          </span></span>
        </label>}
        {input('cost', 'Unit cost (£)')}
        {input('sell', creating ? 'Unit sell (£) · required' : 'Unit sell (£)')}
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
      {editable && (sources.gateways.length > 0 || sources.pax || paxId) && <fieldset className="grid min-w-0 gap-3 rounded-xl border border-stone-200 p-3" disabled={busy || conflict}>
        {sources.pax && <Pax8Picker id={paxId} select={match => {
          setPaxId(match?.id ?? null)
          if (creating && !name.trim() && match) setName(match.name)
          setMessage('')
        }} />}
        {!!sources.gateways.length && <label className={label}>Supplier SKU for comparison
          <input maxLength={100} className={field} value={sku} onChange={e => setSku(e.target.value)} /></label>}
        {(paxId || !!sources.gateways.length) && <Compare key={JSON.stringify([sku, prices.term, paxId])}
          line={{ ...newLine(product), ...prices, sku }} product={{ ...product, paxId }} previewPaxId={paxId}
          sources={sources} update={patch => change({ cost: patch.cost ?? null })} />}
      </fieldset>}
      {editable && <p className="text-xs leading-5 text-stone-600">New quote lines use the saved rates. Existing drafts and issued quotes keep their prices. Saving without a check clears the previous check date.</p>}
      {product.deleted && <p className="text-sm text-stone-600">Restoring this product will make it available to {product.agent ? 'all quote users' : 'pricing staff only'} again.</p>}
      {(message || (!product.deleted && problem && (!creating || sell !== null))) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{message || problem}</p>}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 p-4">
      {canDelete && !creating && !product.deleted && !conflict && <button disabled={busy} className="mr-auto inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
        onClick={() => save('delete')}><Trash2 size={16} /> Delete product</button>}
      <button disabled={busy} className={secondary} onClick={dismiss}>{editable ? 'Cancel' : 'Close'}</button>
      {conflict ? <button className={primary} onClick={() => window.location.reload()}>Refresh list</button>
        : product.deleted && canDelete ? <button className={primary} disabled={busy} onClick={() => save('restore')}>
          <RotateCcw size={16} /> {busy ? 'Restoring…' : 'Restore product'}</button>
        : editable && <>
        <button className={secondary} disabled={busy || !changed || incomplete} onClick={() => save('save')}>{creating ? 'Add product' : 'Save changes'}</button>
        <button className={primary} disabled={busy || incomplete} onClick={() => save('check')}><Check size={16} />
          {busy ? 'Saving…' : creating ? 'Add & mark checked' : changed ? 'Save & mark checked' : 'Mark checked today'}
        </button>
      </>}
    </div>
  </dialog>
}
