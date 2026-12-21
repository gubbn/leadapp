'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Plus, Trash2 } from 'lucide-react'
import { money } from '@/lib/quoteBuilder'
import { formatShortDate } from '@/lib/crm'
import { effectiveEndDate, productBilling, revenueAmounts, type QuoteProduct } from '@/lib/customerRevenue'
import { changeQuoteProduct, quoteProducts } from './productActions'

type Quote = {
  id: string; company_id: string; status: string; won_on?: string | null
  one_off_value: number; subscription_value: number
}
const label = 'grid gap-1 text-xs font-bold text-stone-600'
const button = 'inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50'
const pounds = (value: number | null) => value === null ? '' : Number((value / 100).toFixed(6))
function billing(item: QuoteProduct) {
  return productBilling.find(b => b.cycle === item.cycle && b.term === item.term)
}
function schedule(item: QuoteProduct) {
  if (!item.first_month) return billing(item)?.label
  const frequency = { monthly: 'Monthly', 'one-off': 'One-off', annual: 'Annual' }[item.cycle]
  return frequency + ' · from ' + item.first_month.slice(0, 7)
}

export default function QuoteProducts({ quote, disabled }: { quote: Quote; disabled: boolean }) {
  const { id, company_id, status } = quote
  const [products, setProducts] = useState<QuoteProduct[]>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<QuoteProduct | 'add' | null>(null)
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const row = editing === 'add' ? null : editing
  const won = status === 'won'
  const revenue = '/customers?company=' + company_id + (won && products?.length ? '&quote=' + id : '') + '#revenue'

  useEffect(() => {
    let current = true
    quoteProducts({ id, company_id, status }).then(result => {
      if (!current) return
      if (result.error) setError(result.error)
      else setProducts(result.products)
    }).catch(() => { if (current) setError('Refresh the page to load quote products.') })
    return () => { current = false }
  }, [id, company_id, status])

  useEffect(() => {
    if (!editing) return
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [editing])

  function edit(item: QuoteProduct | 'add' | null) {
    setEditing(item)
    setError('')
    setNotice('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!products || busy || disabled) return
    const remove = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'remove'
    if (remove && !window.confirm('Remove this product from the quote and all linked revenue months?')) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await changeQuoteProduct({ id, company_id, status }, row
        ? { action: remove ? 'remove' : 'edit', id: row.id, revision: row.revision }
        : { action: 'add', line: (products.at(-1)?.line_number ?? 0) + 1 }, form)
      if ('error' in result) { setError(result.error); return }
      const updated = products.filter(p => p.id !== row?.id)
      if (result.product) updated.push(result.product)
      setProducts(updated.sort((a, b) => a.line_number - b.line_number))
      edit(null)
      setNotice(remove ? 'Product removed.' : won && quote.won_on ? 'Product saved to customer revenue.' : 'Product saved to quote.')
    } catch { setError('Refresh and check the product list before retrying.') }
    finally { setBusy(false) }
  }

  const charges = { 'one-off': 0, monthly: 0, annual: 0 }
  for (const product of products ?? []) charges[product.cycle] += revenueAmounts(product).charge
  const mismatch = charges['one-off'] !== Math.round(quote.one_off_value * 100) ||
    charges.monthly !== Math.round(quote.subscription_value * 100)

  return <section id="products" className="mt-6 scroll-mt-24 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-black">Products &amp; services</h2>
        <span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-bold text-stone-600">Admin</span>
      </div>
      <button className={button} disabled={!products || disabled} onClick={() => edit('add')}>
        <Plus size={16} /> Add product or service
      </button>
    </div>
    <p className="mt-2 text-sm leading-6 text-stone-600">
      {won ? quote.won_on ? 'Changes update customer revenue immediately.' : 'Save a Won on date below to include these items in revenue.'
        : 'These items appear in customer revenue when you mark this quote as won.'}
      {' '}<Link className="font-bold text-red-700 hover:underline" href={revenue}>View customer revenue →</Link>
    </p>
    {!editing && error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm font-bold text-emerald-800">{notice}</p>}
    {!error && !products && <p className="mt-3 text-sm text-stone-500">Loading products…</p>}
    {products && products.length > 0 && <>
      <div className="mt-4 max-h-80 overflow-auto rounded-xl border border-stone-200">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="sticky top-0 bg-stone-100 text-xs text-stone-700"><tr>
            <th className="p-3 text-left">Product or service</th>
            {['Qty', 'Unit cost', 'Unit sell', 'Charge ex VAT', ''].map(title => <th className="p-3" key={title}>{title}</th>)}
          </tr></thead>
          <tbody>{products.map(item => <tr key={item.id} className="border-t border-stone-100">
            <td className="min-w-44 max-w-72 whitespace-normal p-3 text-left">
              <strong className="wrap-anywhere">{item.name}</strong>
              <p className="mt-1 text-xs text-stone-600">{schedule(item)}</p>
              {effectiveEndDate(item) && <p className="mt-1 text-xs text-stone-600">Ends {formatShortDate(effectiveEndDate(item))}</p>}
            </td>
            <td className="p-3">{item.quantity}</td>
            <td className="p-3">{item.cost_pence === null ? <span className="font-bold text-amber-800">Cost needed</span> : money(item.cost_pence / 100)}</td>
            <td className="p-3">{money(item.price_pence / 100)}</td>
            <td className="p-3 font-bold">{money(revenueAmounts(item).charge / 100)}</td>
            <td className="p-3"><button disabled={disabled} className="font-bold text-red-700" onClick={() => edit(item)}
              aria-label={'Edit ' + item.name}>Edit</button></td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold">
        <span>One-off {money(charges['one-off'] / 100)}</span>
        <span>Monthly {money(charges.monthly / 100)}</span>
        {charges.annual !== 0 && <span>Annual {money(charges.annual / 100)}</span>}
      </div>
      {mismatch && <p className="mt-2 text-sm text-amber-800">The one-off or monthly charges differ from the saved quote totals below. Check the amounts in both sections.</p>}
    </>}
    {editing && <dialog ref={dialog} aria-labelledby="product-title" onCancel={e => { e.preventDefault(); if (!busy) edit(null) }}
      className="m-auto max-h-[90dvh] w-[min(34rem,94vw)] overflow-auto rounded-2xl bg-white p-6 text-stone-900 shadow-xl backdrop:bg-black/40">
      <form onSubmit={save}>
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <legend id="product-title" className="mb-3 text-xl font-black">{row ? 'Edit product or service' : 'Add product or service'}</legend>
          <label className={label + ' sm:col-span-2'}>Product or service
            <input name="name" className="form-input" defaultValue={row?.name} required maxLength={200} placeholder="e.g. Managed IT support" />
          </label>
          <label className={label}>Quantity
            <input type="number" name="quantity" min={1} max={100000} className="form-input" defaultValue={row?.quantity ?? 1} required />
          </label>
          {row?.first_month ? <div className={label}>Billing
            <input name="billing" type="hidden" value="custom" />
            <p>{schedule(row)}. Change frequency in Revenue &amp; margins.</p></div> :
            <label className={label}>Billing
              <select name="billing" className="form-input" defaultValue={row ? billing(row)?.value : 'one-off'} required>
                {productBilling.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>}
          <label className={label}>Unit cost (£ ex VAT)
            <input name="cost" type="number" className="form-input" step="0.000001" min={0} max={1e7} placeholder="Unknown"
              defaultValue={row ? pounds(row.cost_pence) : ''} />
          </label>
          <label className={label}>Unit selling price (£ ex VAT)
            <input name="price" type="number" className="form-input" step="0.000001" min={-1e7} max={1e7} required
              defaultValue={row ? pounds(row.price_pence) : ''} />
          </label>
          <label className={label + ' sm:col-span-2'}>End date (optional)
            <input type="date" name="end_date" className="form-input" defaultValue={row ? effectiveEndDate(row) : ''}
              min={row?.first_month ?? quote.won_on ?? undefined} />
            <span className="font-normal">An end date overrides the quoted term. Leave blank to use the billing option above.</span>
          </label>
          <p className="col-span-full rounded-lg bg-stone-50 p-3 text-sm leading-5 text-stone-600">
            {won && quote.won_on && 'Changes apply to all linked billing months. '}
            {row ? 'Quote totals and the profit forecast stay unchanged.' : 'If you’ve already entered this charge in customer revenue, adding it here will count it twice when won.'}
          </p>
          {error && <p role="alert" className="col-span-full text-sm font-bold text-red-700">{error}</p>}
          <div className="col-span-full flex flex-wrap items-center justify-end gap-4 text-sm font-bold">
            <button type="button" onClick={() => edit(null)}>Cancel</button>
            <button className={button} type="submit">{busy ? 'Saving…' : 'Save product'}</button>
            {row && <button type="submit" formNoValidate value="remove" className="order-first mr-auto inline-flex items-center gap-1 text-red-700"><Trash2 size={15} /> Remove</button>}
          </div>
        </fieldset>
      </form>
    </dialog>}
  </section>
}
