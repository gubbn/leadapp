'use client'

import { useState } from 'react'
import { effectiveEndDate, productBilling, type QuoteProduct, type RevenueLine } from '@/lib/customerRevenue'
import { termEnd, unitPounds, type ProductChoice } from '@/lib/productChoices'
import ProductSourcePicker from './ProductSourcePicker'

type Props = { companyId: string } & (
  | { mode: 'quote'; row: QuoteProduct | null; quoteId: string; wonOn?: string | null }
  | { mode: 'revenue'; row: RevenueLine | null; month: string; lines: RevenueLine[]; editExisting: (line: RevenueLine) => void }
)
const field = 'grid content-start gap-1 text-xs font-bold text-stone-600'
const amount = (value: number | null) => value === null ? '' : String(value)

export default function ProductFields(props: Props) {
  const { row } = props
  const revenue = props.mode === 'revenue'
  const custom = !revenue && !!row?.first_month
  const initialBilling = row && 'term' in row && row.cycle === 'monthly' && row.term > 1
    ? String(row.term) : row?.cycle ?? (revenue ? 'monthly' : 'one-off')
  const [billing, setBilling] = useState(initialBilling)
  const [name, setName] = useState(row?.name ?? '')
  const [quantity, setQuantity] = useState(String(row?.quantity ?? 1))
  const [cost, setCost] = useState(row ? amount(unitPounds(row.cost_pence)) : '')
  const [price, setPrice] = useState(row ? amount(unitPounds(row.price_pence)) : '')
  const [first, setFirst] = useState(row?.first_month?.slice(0, 7) ?? (revenue ? props.month : ''))
  const [end, setEnd] = useState(row ? effectiveEndDate(row) || undefined : undefined)
  const [source, setSource] = useState<ProductChoice>()
  const selected = productBilling.find(option => option.value === billing)!
  const calculatedEnd = revenue ? termEnd(first, selected.term) : ''
  const linked = revenue && source?.quote && props.lines.find(line =>
    line.id === source.id && line.company_id === props.companyId && line.quote_id === source.quote?.id)

  function choose(item: ProductChoice) {
    setSource(item)
    setName(item.name)
    if (item.quote) setQuantity(String(item.quantity))
    setCost(amount(item.cost))
    setPrice(amount(item.sell))
    if (!custom) setBilling(item.billing)
  }

  return <>
    <ProductSourcePicker companyId={props.companyId} excludeQuote={revenue ? props.row?.quote_id : props.quoteId} choose={choose} />
    {source && <div className="col-span-full space-y-2 rounded-lg bg-stone-100 p-3 text-xs leading-5 text-stone-700">
      <p role="status">Filled from <strong>{source.quote ? source.quote.quote_number + ' · ' + source.quote.status : 'Quote price list'}</strong>.
        {' '}Review the prices and billing before saving. Changes here leave the source unchanged.
        {source.review && ' Check eligibility for this restricted product.'}
      </p>
      {revenue && source.quote && !row && (source.quote.status === 'won' ?
        <div className="space-y-2 font-semibold text-amber-900">
          {linked ? <button type="button" onClick={() => props.editExisting(linked)} className="text-red-700 underline">Edit the existing revenue entry</button> :
            <p>Check revenue before adding this item. Refresh the customer page to see newly linked items.</p>}
          <label key={source.id} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 accent-red-600" required />
            This quote is won. I want to add a separate charge in addition to any linked revenue.
          </label>
        </div> : <p className="font-semibold text-amber-900">This creates a separate charge. If you later mark the source quote won, its items will also appear in revenue.</p>)}
    </div>}
    <label className={field + ' sm:col-span-2'}>Product or service
      <input name="name" className="form-input" value={name} onChange={e => setName(e.target.value)}
        required maxLength={200} placeholder="e.g. Managed IT support" />
    </label>
    <label className={field}>Quantity
      <input type="number" name="quantity" min={1} max={100000} className="form-input" value={quantity}
        onChange={e => setQuantity(e.target.value)} required />
    </label>
    {custom ? <div className={field}>Billing
      <input name="billing" type="hidden" value="custom" />
      <p>{selected.cycle} from {first}. Change frequency in Revenue &amp; margins.</p>
    </div> : <label className={field}>{revenue ? 'Billing frequency' : 'Billing'}
      <select name="billing" className="form-input" value={billing} onChange={e => setBilling(e.target.value)} required>
        {productBilling.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>}
    <label className={field}>Unit cost (£ ex VAT)
      <input name="cost" type="number" className="form-input" step="0.000001" min={0} max={1e7} placeholder="Unknown"
        value={cost} onChange={e => setCost(e.target.value)} />
    </label>
    <label className={field}>Unit selling price (£ ex VAT)
      <input name="price" type="number" className="form-input" step="0.000001" min={-1e7} max={1e7} required
        value={price} onChange={e => setPrice(e.target.value)} />
    </label>
    {revenue && <>
      <input name="cycle" type="hidden" value={selected.cycle} />
      <label className={field}>{selected.cycle === 'one-off' ? 'Billing month' : 'First billing month'}
        <input type="month" name="first" required value={first} onChange={e => setFirst(e.target.value)} className="form-input" />
      </label>
    </>}
    <label className={field + (revenue ? '' : ' sm:col-span-2')}>{selected.cycle === 'one-off' ? 'Expiry date (optional)' : 'End date (optional)'}
      <input type="date" name="end_date" className="form-input" value={end ?? calculatedEnd}
        min={revenue ? (first ? first + '-01' : undefined) : row?.first_month ?? props.wonOn ?? undefined}
        onChange={e => setEnd(e.target.value || undefined)} />
      {selected.cycle === 'one-off' ? <span className="font-normal">Charged once. An expiry date only adds a reminder.</span> : (!revenue || calculatedEnd) && <span className="font-normal">
        {calculatedEnd ? 'Based on the first billing month unless overridden.' : 'An end date overrides the billing term.'}
      </span>}
    </label>
  </>
}
