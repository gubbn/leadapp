'use client'

import { useState, type FormEvent } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { formatCurrency } from '@/lib/crm'
import { billed, profitability, revenueTotals, type RevenueLine } from '@/lib/customerRevenue'
import { changeRevenue, customerRevenue } from './revenueActions'

type Company = { id: string; company_name: string }
const money = (pence: number) => formatCurrency(pence / 100, 2)
const cycles = { monthly: 'Monthly', annual: 'Annual', 'one-off': 'One-off' }
const button = 'rounded-lg bg-stone-900 px-3 py-2 text-sm font-bold text-white hover:bg-stone-700 disabled:opacity-50'
const field = 'grid gap-1 text-xs font-bold text-stone-600'
const today = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', month: '2-digit', year: 'numeric' }).formatToParts(new Date())
  return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value
}

export default function Revenue({ companies, initial }: { companies: Company[]; initial: NonNullable<Awaited<ReturnType<typeof customerRevenue>>> }) {
  const [lines, setLines] = useState(initial.lines)
  const [company, select] = useState('')
  const [month, setMonth] = useState(today)
  const [editing, setEditing] = useState<RevenueLine | 'add' | null>(null)
  const [cycle, setCycle] = useState<RevenueLine['cycle']>('monthly')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const row = editing && editing !== 'add' ? editing : null
  const names = new Map(companies.map(c => [c.id, c.company_name]))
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
    if (busy || (remove && !window.confirm('Delete this product or service from all months? To keep history, set a last month instead.'))) return
    const id = String(form.get('company'))
    setBusy(true)
    setError('')
    try {
      const problem = await changeRevenue(id, form, row?.id, row?.revision, remove)
      if (problem) { setError(problem); return }
      edit(null)
      const refreshed = await customerRevenue()
      if (!refreshed || refreshed.error) {
        setLines([])
        setError('Saved. Refresh to check updated totals.')
        return
      }
      setLines(refreshed.lines)
      select(id)
      const first = String(form.get('first'))
      if (!remove && (!row || row.first_month.slice(0, 7) !== first)) setMonth(first)
      setNotice(remove ? 'Entry removed.' : 'Entry saved.')
    } catch { setError('Refresh and check the record before retrying.') }
    finally { setBusy(false) }
  }

  return <details className="mt-6 rounded-2xl border border-stone-200 bg-white shadow-sm">
    <summary className="flex cursor-pointer flex-wrap items-center gap-3 p-5">
      <h2 className="text-lg font-black">Revenue &amp; margins</h2>
      <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-600">Admin</span>
      <ChevronDown size={20} className="ml-auto" />
    </summary>
    {initial.error ? <p role="alert" className="px-5 pb-5 text-sm text-amber-800">{initial.error}</p> :
    <div className="space-y-4 border-t border-stone-100 p-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className={field + ' min-w-0 flex-1'}>Customer
          <select disabled={!!editing || busy} className="form-input" value={company} onChange={e => { select(e.target.value); setNotice('') }}>
            <option value="">All customers</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
        </label>
        <label className={field}>Billing month<input type="month" className="form-input" value={month} disabled={!!editing || busy}
          onChange={e => { if (e.target.value) setMonth(e.target.value) }} /></label>
        {!editing && <button disabled={busy || !companies.length} onClick={() => edit('add')} className={button + ' inline-flex items-center gap-2'}>
          <Plus size={16} /> Add product or service</button>}
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {metrics.map(([label, value], i) => <div key={label} className={'rounded-xl p-4 ' + (i < 2 ? 'bg-stone-50' :
          total.profit < 0 ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900')}>
          <p className="text-xs font-bold">{label}</p>
          <p className="mt-1 break-all text-xl font-black tracking-tight">{value}</p>
        </div>)}
      </div>
      <p className="text-xs leading-5 text-stone-600">Scheduled amounts in GBP excluding VAT. Annual items count in their renewal month. One-offs count once.
        Gross margin is profit divided by charges. Quote forecasts are separate.</p>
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
          <label className={field + ' sm:col-span-2'}>Product or service<input className="form-input" name="name" required maxLength={120}
            defaultValue={row?.name} placeholder="e.g. Managed IT support" /></label>
          <label className={field}>Billing frequency<select name="cycle" className="form-input" value={cycle}
            onChange={e => setCycle(e.target.value as RevenueLine['cycle'])}>
            {Object.entries(cycles).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label className={field}>Quantity<input type="number" name="quantity" min={1} max={100000} required defaultValue={row?.quantity ?? 1} className="form-input" /></label>
          <label className={field}>Cost per unit (£)<input type="number" name="cost" min={0} max={9999999.99} step="0.01" required
            defaultValue={row ? (row.cost_pence / 100).toFixed(2) : ''} className="form-input" /></label>
          <label className={field}>Charge per unit (£)<input type="number" name="price" min={0} max={9999999.99} step="0.01" required
            defaultValue={row ? (row.price_pence / 100).toFixed(2) : ''} className="form-input" /></label>
          <label className={field}>{cycle === 'one-off' ? 'Billing month' : 'First billing month'}
            <input type="month" name="first" required defaultValue={row?.first_month.slice(0,7) ?? month} className="form-input" /></label>
          {cycle !== 'one-off' && <label className={field}>Last month (optional)
            <input type="month" name="last" defaultValue={row?.last_month?.slice(0,7)} className="form-input" /></label>}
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
            const calc = profitability(item.cost_pence * item.quantity, item.price_pence * item.quantity)
            const due = billed(item, month)
            return <tr key={item.id} className={'border-t border-stone-100 ' + (due ? '' : 'text-stone-500')}>
              <td className="p-3 text-left"><strong>{item.name}</strong><p className="text-xs text-stone-500">{names.get(item.company_id)}</p></td>
              <td className="p-3 text-left">{cycles[item.cycle]} · {item.first_month.slice(0, 7)}{item.last_month && ' to ' + item.last_month.slice(0, 7)}
                {!due && <p className="text-xs">Outside this month</p>}</td>
              <td className="p-3">{item.quantity}</td>
              <td className="p-3">{money(calc.cost)}</td><td className="p-3">{money(calc.charge)}</td>
              <td className={'p-3 font-bold ' + (calc.profit < 0 ? 'text-red-700' : '')}>{money(calc.profit)}</td>
              <td className="p-3">{calc.margin}</td>
              <td className="p-3"><button disabled={!!editing || busy} className="font-bold text-red-700 disabled:opacity-40" onClick={() => edit(item)}>Edit</button></td>
            </tr>
          })}</tbody>
        </table>
      </div> : <p className="text-sm text-stone-500">Add a product or service to start tracking this customer’s costs and charges.</p>}
    </div>}
  </details>
}
