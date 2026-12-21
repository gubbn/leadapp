'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import ApprovedQuoteBadge from '@/app/components/ApprovedQuoteBadge'
import { formatCurrency, formatShortDate } from '@/lib/crm'
import { billed, effectiveEndDate, profitability, revenueAmounts, revenueTotals, type RevenueLine } from '@/lib/customerRevenue'
import { changeRevenue, customerRevenue } from './revenueActions'

type Company = { id: string; company_name: string }
const money = (pence: number | null) => pence === null ? '—' : formatCurrency(pence / 100, 2)
const unit = (pence: number | null) => pence === null ? '' : Number((pence / 100).toFixed(6))
const cycles = { monthly: 'Monthly', annual: 'Annual', 'one-off': 'One-off' }
const button = 'rounded-lg bg-stone-900 px-3 py-2 text-sm font-bold text-white hover:bg-stone-700 disabled:opacity-50'
const field = 'grid gap-1 text-xs font-bold text-stone-600'
const today = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', month: '2-digit', year: 'numeric' }).formatToParts(new Date())
  return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value
}

export default function Revenue({ companies, initial }: { companies: Company[]; initial: NonNullable<Awaited<ReturnType<typeof customerRevenue>>> }) {
  const params = useSearchParams()
  const quoteId = params.get('quote')
  const linked = initial.lines.find(line => line.quote_id === quoteId)
  const [lines, setLines] = useState(initial.lines)
  const [company, select] = useState(() => linked?.company_id ?? companies.find(c => c.id === params.get('company'))?.id ?? '')
  const [month, setMonth] = useState(() => linked?.first_month.slice(0, 7) ?? today())
  const [editing, setEditing] = useState<RevenueLine | 'add' | null>(null)
  const [cycle, setCycle] = useState<RevenueLine['cycle']>('monthly')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const row = editing && editing !== 'add' ? editing : null
  const names = new Map(companies.map(c => [c.id, c.company_name]))
  for (const line of lines) if (line.company_name) names.set(line.company_id, line.company_name)
  const canAdd = company ? companies.some(c => c.id === company) : !!companies.length
  const quoted = !!row?.quote_id
  const items = lines.filter(line => !company || line.company_id === company)
    .sort((a, b) => Number(billed(b, month)) - Number(billed(a, month)) || a.name.localeCompare(b.name))
  const total = revenueTotals(items, month)
  const metrics = [
    ['Customer charges', money(total.charge)], ['Direct spend', money(total.cost)],
    ['Gross profit', money(total.profit)], ['Gross margin', total.margin],
  ]

  function edit(item: RevenueLine | 'add' | null) {
    setEditing(item)
    setCycle(item && item !== 'add' ? item.cycle : 'monthly')
    setError('')
    setNotice('')
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const remove = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'remove'
    if (busy || (remove && !window.confirm('Delete this product or service from all months? To keep history, set an end date instead.'))) return
    const id = String(form.get('company'))
    setBusy(true)
    setError('')
    try {
      const problem = await changeRevenue(id, form, row?.id, row?.revision, remove, row?.quote_id)
      if (problem) { setError(problem); return }
      edit(null)
      const refreshed = await customerRevenue()
      if (!refreshed || refreshed.error) {
        setLines([])
        setError('Saved. Refresh to check updated totals.')
        return
      }
      setLines(refreshed.lines)
      select(companies.some(c => c.id === id) || refreshed.lines.some(line => line.company_id === id) ? id : '')
      const first = String(form.get('first'))
      if (!remove && (!row || row.first_month.slice(0, 7) !== first)) setMonth(first)
      setNotice(remove ? 'Entry removed.' : 'Entry saved.')
    } catch { setError('Refresh and check the record before retrying.') }
    finally { setBusy(false) }
  }

  return <details id="revenue" open={!!quoteId || params.has('company')} className="mt-6 rounded-2xl border border-stone-200 bg-white shadow-sm">
    <summary className="flex cursor-pointer flex-wrap items-center gap-3 p-5">
      <h2 className="text-lg font-black">Revenue &amp; margins</h2>
      <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-600">Admin</span>
      <span className="text-sm text-stone-600">Manage products &amp; services</span>
      <ChevronDown size={20} className="ml-auto" />
    </summary>
    {initial.error ? <p role="alert" className="px-5 pb-5 text-sm text-amber-800">{initial.error}</p> :
    <div className="space-y-4 border-t border-stone-100 p-5">
      {quoteId && !linked && <p className="text-sm text-stone-600">This quote has no linked revenue entries. Check the customer before adding charges.</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className={field + ' min-w-0 flex-1'}>Customer
          <select disabled={!!editing || busy} className="form-input" value={company} onChange={e => { select(e.target.value); setNotice('') }}>
            <option value="">All customers</option>
            {Array.from(names).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className={field}>Billing month<input type="month" className="form-input" value={month} disabled={!!editing || busy}
          onChange={e => { if (e.target.value) setMonth(e.target.value) }} /></label>
        {!editing && <button disabled={busy || !canAdd} onClick={() => edit('add')} className={button + ' inline-flex items-center gap-2'}>
          <Plus size={16} /> Add product or service</button>}
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {metrics.map(([label, value], i) => <div key={label} className={'rounded-xl p-4 ' + (i < 2 || total.profit === null ? 'bg-stone-50' :
          total.profit < 0 ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900')}>
          <p className="text-xs font-bold">{label}</p>
          <p className="mt-1 break-all text-xl font-black tracking-tight">{value}</p>
        </div>)}
      </div>
      <p className="text-xs leading-5 text-stone-600">Scheduled amounts in GBP excluding VAT. Won quote items start in the win month and run for the quoted term unless edited.
        Annual items count in their renewal month. One-offs count once. Quote forecasts are separate.</p>
      {total.cost === null && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
        Enter missing costs below to calculate spend, profit and margin for this month.
      </p>}
      {company && !canAdd && <p className="text-sm text-stone-600">This company has a won quote. Mark it as a customer to add other services.</p>}
      {notice && <p role="status" className="text-sm font-bold text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      {editing && <form key={row?.id ?? 'add'} onSubmit={save} className="rounded-xl border border-stone-200 bg-stone-50 p-4">
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <legend className="mb-3 font-black">{row ? 'Edit entry' : 'New product or service'}</legend>
          <label className={field + ' sm:col-span-2'}>Customer
            {row ? <><input type="hidden" name="company" value={row.company_id} /><span className="py-3">{names.get(row.company_id)}</span></>
              : <select name="company" className="form-input" defaultValue={company} required>
                <option value="">Select a customer</option>
                {companies.map(c => <option key={c.id} value={c.id}>{c.company_name}</option>)}
              </select>}
          </label>
          <label className={field + ' sm:col-span-2'}>Product or service<input className="form-input" name="name" required maxLength={quoted ? 200 : 120}
            defaultValue={row?.name} placeholder="e.g. Managed IT support" /></label>
          <label className={field}>Billing frequency<select name="cycle" className="form-input" value={cycle}
            onChange={e => setCycle(e.target.value as RevenueLine['cycle'])}>
            {Object.entries(cycles).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label className={field}>Quantity<input type="number" name="quantity" min={1} max={100000} required defaultValue={row?.quantity ?? 1} className="form-input" /></label>
          <label className={field}>Cost per unit (£)<input type="number" name="cost" min={0} max={quoted ? 1e7 : 9999999.99}
            step={quoted ? '0.000001' : '0.01'} required={!quoted} placeholder={quoted ? 'Unknown' : undefined}
            defaultValue={row ? unit(row.cost_pence) : ''} className="form-input" /></label>
          <label className={field}>Charge per unit (£)<input type="number" name="price" min={quoted ? -1e7 : 0} max={quoted ? 1e7 : 9999999.99}
            step={quoted ? '0.000001' : '0.01'} required defaultValue={row ? unit(row.price_pence) : ''} className="form-input" /></label>
          <label className={field}>{cycle === 'one-off' ? 'Billing month' : 'First billing month'}
            <input type="month" name="first" required defaultValue={row?.first_month.slice(0,7) ?? month} className="form-input" /></label>
          <label className={field}>End date (optional)
            <input type="date" name="end_date" defaultValue={row ? effectiveEndDate(row) : ''} className="form-input" /></label>
          <p className="col-span-full text-xs text-stone-600">End dates appear in admin expiry reminders. Recurring charges include the final month. One-offs only count once.</p>
          {quoted && <p className="col-span-full text-sm text-stone-600">These changes affect revenue only. Quote {row?.quote_number} stays as issued.</p>}
          <div className="col-span-full flex flex-wrap items-center justify-end gap-4 text-sm font-bold">
            {row && <button type="submit" formNoValidate value="remove" className="mr-auto inline-flex items-center gap-2 text-red-700"><Trash2 size={15} /> Delete</button>}
            <button type="button" onClick={() => edit(null)}>Cancel</button>
            <button type="submit" className={button}>{busy ? 'Saving…' : 'Save entry'}</button>
          </div>
        </fieldset>
      </form>}
      {items.length ? <div className="max-h-96 overflow-auto rounded-xl border border-stone-200">
        <table className="w-full whitespace-nowrap text-right text-sm">
          <thead className="sticky top-0 bg-stone-100 text-xs text-stone-600"><tr>
            {['Product or service', 'Schedule', 'Qty', 'Spend', 'Charges', 'Profit', 'Margin', ''].map((h, i) =>
              <th key={h} className={'p-3 ' + (i < 2 ? 'text-left' : '')}>{h}</th>)}
          </tr></thead>
          <tbody>{items.map(item => {
            const { cost, charge } = revenueAmounts(item)
            const calc = profitability(cost, charge)
            const due = billed(item, month)
            return <tr key={item.id} className={'border-t border-stone-100 ' + (due ? '' : 'text-stone-500')}>
              <td className="p-3 text-left"><strong>{item.name}</strong><p className="text-xs text-stone-500">{names.get(item.company_id)}</p>
                {item.quote_id && <div className="mt-1 flex items-center gap-2">
                  <Link href={'/quotes/' + item.quote_id} className="text-xs font-bold text-red-700 hover:underline">{item.quote_number}</Link>
                  <ApprovedQuoteBadge status="won" />
                </div>}
              </td>
              <td className="p-3 text-left">{cycles[item.cycle]} · {item.first_month.slice(0, 7)}
                {effectiveEndDate(item) && <p className="text-xs">Ends {formatShortDate(effectiveEndDate(item))}</p>}
                {!due && <p className="text-xs">Outside this month</p>}</td>
              <td className="p-3">{item.quantity}</td>
              <td className="p-3">{calc.cost === null ? <span className="font-bold text-amber-800">Cost needed</span> : money(calc.cost)}</td><td className="p-3">{money(calc.charge)}</td>
              <td className={'p-3 font-bold ' + (calc.profit !== null && calc.profit < 0 ? 'text-red-700' : '')}>{money(calc.profit)}</td>
              <td className="p-3">{calc.margin}</td>
              <td className="p-3"><button disabled={!!editing || busy} className="font-bold text-red-700 disabled:opacity-40" onClick={() => edit(item)}>Edit</button></td>
            </tr>
          })}</tbody>
        </table>
      </div> : <p className="text-sm text-stone-500">Add a product or service to start tracking this customer’s costs and charges.</p>}
    </div>}
  </details>
}
