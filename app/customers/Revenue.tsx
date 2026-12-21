'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import ProductFields from '@/app/components/ProductFields'
import ApprovedQuoteBadge from '@/app/components/ApprovedQuoteBadge'
import { formatCurrency, formatShortDate } from '@/lib/crm'
import { billed, effectiveEndDate, profitability, revenueAmounts, revenueTotals, scheduledValues, type RevenueLine } from '@/lib/customerRevenue'
import { changeRevenue, customerRevenue } from './revenueActions'
import RevenueTotals from './RevenueTotals'
import { warrantyToday } from '@/lib/warrantyImportHelpers'

type Profile = NonNullable<Awaited<ReturnType<typeof customerRevenue>>>
const money = (pence: number | null) => pence === null ? '—' : formatCurrency(pence / 100, 2)
const cycles = { monthly: 'Monthly', annual: 'Annual', 'one-off': 'One-off' }
const button = 'rounded-lg bg-stone-900 px-3 py-2 text-sm font-bold text-white hover:bg-stone-700 disabled:opacity-50'
const field = 'grid gap-1 text-xs font-bold text-stone-600'

export default function Revenue({ companyId }: { companyId: string }) {
  const [profile, setProfile] = useState<Profile | null>()
  const params = useSearchParams()
  useEffect(() => {
    let current = true
    customerRevenue(companyId).then(result => {
      if (current) setProfile(result)
    }).catch(() => {
      if (current) setProfile({ lines: [], canAdd: false, error: 'Could not load revenue. Refresh to try again.' })
    })
    return () => { current = false }
  }, [companyId])
  if (!profile) return null
  return <RevenueEditor key={params.toString()} profile={profile} setProfile={setProfile} companyId={companyId}
    quoteId={params.get('quote')} itemId={params.get('item')} requestedMonth={params.get('month')} />
}

function RevenueEditor({ companyId, profile, setProfile, quoteId, itemId, requestedMonth }: {
  companyId: string; profile: Profile; setProfile: (data: Profile) => void
  quoteId: string | null; itemId: string | null; requestedMonth: string | null
}) {
  const { lines } = profile
  const value = scheduledValues([{ id: companyId }], lines, warrantyToday().slice(0, 7))
  const linked = lines.find(line => line.quote_id === quoteId)
  const [month, setMonth] = useState(() => requestedMonth && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(requestedMonth)
    ? requestedMonth : linked?.first_month.slice(0, 7) ?? warrantyToday().slice(0, 7))
  const [editing, setEditing] = useState<RevenueLine | 'add' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const row = editing && editing !== 'add' ? editing : null
  const quoted = !!row?.quote_id
  const highlight = (line: RevenueLine) => line.id === itemId || (!!quoteId && line.quote_id === quoteId)
  const items = [...lines].sort((a, b) => Number(highlight(b)) - Number(highlight(a)) ||
    Number(billed(b, month)) - Number(billed(a, month)) || a.name.localeCompare(b.name))
  const total = revenueTotals(items, month)

  useEffect(() => {
    if (window.location.hash === '#revenue') document.getElementById('revenue')?.scrollIntoView()
    if (window.location.hash === '#company-details') document.getElementById('company-details')?.scrollIntoView()
  }, [])

  function edit(item: RevenueLine | 'add' | null) {
    setEditing(item)
    setError('')
    setNotice('')
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const remove = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'remove'
    if (busy || (remove && !window.confirm('Delete this product or service from all months? To keep history, set an end date instead.'))) return
    setBusy(true)
    setError('')
    try {
      const problem = await changeRevenue(companyId, form, row?.id, row?.revision, remove, row?.quote_id)
      if (problem) { setError(problem); return }
      edit(null)
      const refreshed = await customerRevenue(companyId)
      if (!refreshed || refreshed.error) {
        setProfile({ lines: [], canAdd: false, error: 'Saved. Refresh to check updated totals.' })
        return
      }
      setProfile(refreshed)
      const first = String(form.get('first'))
      if (!remove && (!row || row.first_month.slice(0, 7) !== first)) setMonth(first)
      setNotice(remove ? 'Entry removed.' : 'Entry saved.')
    } catch { setError('Refresh and check the record before retrying.') }
    finally { setBusy(false) }
  }

  return <details id="revenue" open className="mt-6 scroll-mt-24 rounded-2xl border border-stone-200 bg-white shadow-sm">
    <summary className="flex cursor-pointer flex-wrap items-center gap-3 p-5">
      <h2 className="text-lg font-black">Revenue &amp; margins</h2>
      <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-600">Admin</span>
      {!profile.error && <span className="text-sm text-stone-600">Customer value · Next 12 months <strong className="text-stone-900">{money(value.total)}</strong></span>}
      <ChevronDown size={20} className="ml-auto" />
    </summary>
    {profile.error ? <p role="alert" className="px-5 pb-5 text-sm text-amber-800">{profile.error}</p> :
    <div className="space-y-4 border-t border-stone-100 p-5">
      {quoteId && !linked && <p className="text-sm text-stone-600">This quote has no linked revenue entries. Check the customer before adding charges.</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className={field}>Billing month<input type="month" className="form-input" value={month} disabled={!!editing || busy}
          onChange={e => { if (e.target.value) setMonth(e.target.value) }} /></label>
        {!editing && <button disabled={busy || !profile.canAdd} onClick={() => edit('add')} className={button + ' inline-flex items-center gap-2'}>
          <Plus size={16} /> Add product or service</button>}
        <Link href={'/customers/dashboard?month=' + month} prefetch={false} className="ml-auto py-2 text-sm font-bold text-red-700 hover:underline">Customer dashboard →</Link>
      </div>
      <RevenueTotals total={total} />
      <p className="text-xs leading-5 text-stone-600">Scheduled amounts in GBP excluding VAT. Won quote items start in the win month and run for the quoted term unless edited.
        Annual items count in their renewal month. One-offs count once. Quote forecasts are separate.</p>
      {total.cost === null && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
        Enter missing costs below to calculate spend, profit and margin for this month.
      </p>}
      {!profile.canAdd && <p className="text-sm text-stone-600">Mark this company as a customer to add services outside won quotes.</p>}
      {notice && <p role="status" className="text-sm font-bold text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      {editing && <form key={row?.id ?? 'add'} onSubmit={save} className="rounded-xl border border-stone-200 bg-stone-50 p-4">
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <legend className="mb-3 font-black">{row ? 'Edit entry' : 'New product or service'}</legend>
          <ProductFields mode="revenue" companyId={companyId} row={row} month={month}
            lines={lines} editExisting={edit} />
          <p className="col-span-full text-xs text-stone-600">End dates appear in admin expiry reminders. Recurring charges include the final month. One-offs only count once.</p>
          {quoted && <p className="col-span-full text-sm text-stone-600">These changes affect revenue only. Quote {row?.quote_number} stays as issued.</p>}
          <div className="col-span-full flex flex-wrap items-center justify-end gap-4 text-sm font-bold">
            <button type="button" onClick={() => edit(null)}>Cancel</button>
            <button type="submit" className={button}>{busy ? 'Saving…' : 'Save entry'}</button>
            {row && <button type="submit" formNoValidate value="remove" className="order-first mr-auto inline-flex items-center gap-2 text-red-700"><Trash2 size={15} /> Delete</button>}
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
            return <tr key={item.id} className={'border-t border-stone-100 ' + (highlight(item) ? 'bg-amber-50' : due ? '' : 'text-stone-500')}>
              <td className="min-w-40 max-w-72 whitespace-normal wrap-anywhere p-3 text-left"><strong>{item.name}</strong>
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
      </div> : <p className="text-sm text-stone-500">Add products, services and contract charges to start tracking customer value. A contract end date alone adds no charges.</p>}
    </div>}
  </details>
}
