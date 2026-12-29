'use client'

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Trash2 } from 'lucide-react'
import AppHeader from '@/app/components/AppHeader'
import { formatCurrency, formatShortDate } from '@/lib/crm'
import { addBusinessDays, appendLossReason, firstBillValue, isMissingQuoteActionColumns, isOpenQuote, profitTotals, QUOTE_ACTION_COLUMNS, QUOTE_ACTION_SETUP, quoteToday, type QuoteActionDates } from '@/lib/quoteActions'
import { supabase } from '@/lib/supabaseClient'
import { saveQuoteFollowUp } from './saveQuoteFollowUp'
import { confirmQuoteDeletion, deleteQuote, loadProfits, recordQuote } from './quoteRegister'
import ProfitEditor, { ProfitField } from './ProfitEditor'
import QuoteNumber from './QuoteNumber'
import LossReasonDialog from './LossReasonDialog'
import WonQuoteDialog from './WonQuoteDialog'

type Company = { id: string; company_name: string }
type Contact = { id: string; first_name: string | null; last_name: string | null; company_id: string | null }
type Deal = { id: string; company_id: string; name: string; stage: string }
type Quote = QuoteActionDates & {
  id: string
  quote_number: string
  one_off_value: number | null
  subscription_value: number | null
  chase_due_date: string
  status: string
  companies: Company | Company[] | null
  contacts: Pick<Contact, 'id' | 'first_name' | 'last_name'> | Pick<Contact, 'id' | 'first_name' | 'last_name'>[] | null
}

const quoteColumns = 'id,quote_number,one_off_value,subscription_value,issued_on,chase_due_date,status,companies(id,company_name),contacts(id,first_name,last_name)'
const statuses = ['issued', 'chased', 'won', 'lost', 'withdrawn']

type WonQuoteValues = {
  overall: number | string | null
  this_month: number | string | null
  without_date: number
  notice?: string
}

export default function QuotesPage() {
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [wonValues, setWonValues] = useState<WonQuoteValues | null>(null)
  const [profits, setProfits] = useState<Awaited<ReturnType<typeof loadProfits>>>({ amounts: null })
  const [companies, setCompanies] = useState<Company[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [showClosedQuotes, setShowClosedQuotes] = useState(false)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [losing, setLosing] = useState<Quote | null>(null)
  const [wonId, setWonId] = useState<string | null>(null)
  const today = quoteToday()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const [quotesResult, companiesResult, contactsResult, dealsResult, wonQuoteValues, profitResult] = await Promise.all([
      loadQuotes(),
      supabase.from('companies').select('id,company_name').order('company_name'),
      supabase.from('contacts').select('id,first_name,last_name,company_id').eq('is_active', true).order('last_name'),
      loadLinkableDeals(),
      loadWonQuoteValues(),
      loadProfits(),
    ])
    const firstError = [quotesResult.error, companiesResult.error, contactsResult.error, dealsResult.error].find(Boolean)
    if (firstError) setError(firstError.message)
    setQuotes((quotesResult.data ?? []) as Quote[])
    setWonValues(wonQuoteValues)
    setProfits(quotesResult.error ? { amounts: null } : profitResult)
    setCompanies((companiesResult.data ?? []) as Company[])
    setContacts((contactsResult.data ?? []) as Contact[])
    setDeals((dealsResult.data ?? []) as Deal[])
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const visibleQuotes = showClosedQuotes ? quotes : quotes.filter((quote) => isOpenQuote(quote.status))
  const profit = profits.amounts && profitTotals(quotes, profits.amounts)

  async function remove(quote: Quote) {
    if (savingId || !confirmQuoteDeletion(quote.quote_number, companyName(quote.companies))) return
    setSavingId(quote.id)
    setError('')
    try {
      await deleteQuote(quote)
      await load()
    } catch (e) { setError((e as Error).message) } finally { setSavingId(null) }
  }

  const totals = useMemo(() => ({
    open: quotes.filter((quote) => isOpenQuote(quote.status)).length,
    due: quotes.filter((quote) => isOpenQuote(quote.status) && quote.chase_due_date <= today).length,
    oneOff: quotes.filter((quote) => isOpenQuote(quote.status)).reduce((sum, quote) => sum + Number(quote.one_off_value ?? 0), 0),
    subscriptions: quotes.filter((quote) => isOpenQuote(quote.status)).reduce((sum, quote) => sum + Number(quote.subscription_value ?? 0), 0),
  }), [quotes, today])

  async function markLost(reason: string) {
    if (!losing || savingId) return
    setSavingId(losing.id)
    setError('')
    try {
      // Fetch notes only when needed. Guard against a colleague changing them
      // between reading and appending, including long itemised builder notes.
      const { data: latest, error } = await supabase.from('quotes').select('notes,updated_at')
        .eq('id', losing.id).eq('status', losing.status).maybeSingle()
      const conflict = 'This quote has changed. Refresh the page before marking it lost.'
      if (error) throw Error(error.message)
      if (!latest) throw Error(conflict)
      const { data, error: saveError } = await supabase.from('quotes')
        .update({ status: 'lost', notes: appendLossReason(latest.notes, reason), updated_at: new Date().toISOString() })
        .eq('id', losing.id).eq('status', losing.status).eq('updated_at', latest.updated_at)
        .select('status').maybeSingle()
      if (saveError) throw Error(saveError.message)
      if (!data) throw Error(conflict)
      setQuotes(current => current.map(item => item.id === losing.id ? { ...item, status: data.status } : item))
      setLosing(null)
      if (losing.status === 'won') setWonValues(await loadWonQuoteValues())
    } finally { setSavingId(null) }
  }

  async function setStatus(quote: Quote, status: string) {
    if (savingId) return
    if (status === 'lost') { setLosing(quote); return }
    setSavingId(quote.id)
    setError('')
    const now = new Date()
    const chasedOn = quoteToday(now)
    const trackChase = quote.last_chased_on !== undefined
    const update = {
      status,
      updated_at: now.toISOString(),
      ...(status === 'chased' ? { chase_due_date: addBusinessDays(chasedOn, 5) } : {}),
      ...(status === 'chased' && trackChase ? { last_chased_on: chasedOn } : {}),
    }
    const { data, error: saveError } = await supabase
      .from('quotes')
      .update(update)
      .eq('id', quote.id)
      .eq('status', quote.status)
      .select(trackChase ? `status,chase_due_date,${QUOTE_ACTION_COLUMNS}` : 'status,chase_due_date')
      .single<Partial<Quote>>()

    if (saveError) {
      setError(saveError.message)
    } else {
      setQuotes((current) => current.map((item) => item.id === quote.id
        ? { ...item, ...data }
        : item))
      if (data.status === 'won' && quote.status !== 'won') setWonId(quote.id)
      if (quote.status === 'won' || status === 'won') setWonValues(await loadWonQuoteValues())
    }
    setSavingId(null)
  }

  async function setFollowUp(quote: Quote, checked: boolean) {
    if (savingId || quote.follow_up_sent_on === undefined) return
    setSavingId(quote.id)
    setError('')
    try {
      const { data, error: saveError } = await saveQuoteFollowUp(quote.id, quote.follow_up_sent_on, checked)
      if (saveError) setError(saveError.message)
      else setQuotes((current) => current.map((item) => item.id === quote.id ? { ...item, ...data } : item))
    } finally {
      setSavingId(null)
    }
  }

  return <main className="min-h-screen bg-stone-100 text-stone-900"><AppHeader />
    {losing && <LossReasonDialog number={losing.quote_number} cancel={() => setLosing(null)} confirm={markLost} />}
    {wonId && <WonQuoteDialog quoteId={wonId} close={() => setWonId(null)} />}
    <section className="border-b border-stone-200 bg-gradient-to-br from-white via-stone-50 to-red-50"><div className="mx-auto max-w-7xl px-4 py-9"><div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-black uppercase tracking-wide text-red-700">Revenue</p><h1 className="mt-4 text-balance text-4xl font-black tracking-tight text-stone-950 md:text-5xl">Quotes and follow-ups</h1><p className="mt-4 max-w-2xl text-base leading-7 text-stone-600">Check quote values, record customer responses and see which follow-ups are due.</p></div><div className="flex flex-wrap items-center gap-3"><Link href="/quotes/builder" className="rounded-xl bg-red-600 px-5 py-3 text-sm font-black text-white shadow-sm hover:bg-red-700">Build a quote</Link><button onClick={() => setShowForm(true)} className="rounded-xl border border-stone-300 bg-white px-5 py-3 text-sm font-bold">Record existing quote</button></div></div></div></section>
    <section className="mx-auto max-w-7xl px-4 py-8">
      {error ? <p className="mb-6 rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p> : null}
      {showForm ? <QuoteForm companies={companies} contacts={contacts} deals={deals} canManageProfit={!!profits.amounts} onClose={() => setShowForm(false)} onSaved={load} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Open quotes" value={totals.open} /><Metric label="Follow-ups due" value={totals.due} urgent={totals.due > 0} /><Metric label="One-off value" value={formatCurrency(totals.oneOff)} /><Metric label="Subscription value" value={formatCurrency(totals.subscriptions)} /></div>
      <section className={'mt-4 grid gap-4 sm:grid-cols-2' + (profit ? ' lg:grid-cols-4' : '')} aria-label="Quote outcomes">
        <Metric label="Won quote value overall" value={wonValues?.overall == null ? '—' : formatCurrency(wonValues.overall, 2)} />
        <Metric label="Won quote value this month" value={wonValues?.this_month == null ? '—' : formatCurrency(wonValues.this_month, 2)} />
        {profit && <>
          <Metric label="Forecasted profit" value={formatCurrency(profit.forecast, 2)} />
          <Metric label="Won profit" value={formatCurrency(profit.won, 2)} />
        </>}
      </section>
      {profits.notice && <p className="mt-3 text-sm text-amber-800">{profits.notice}</p>}
      {profit && <p className="mt-3 text-sm text-stone-600">
        Only admins can see profit and margins. Margins use the first bill excluding VAT. Forecasts include issued and chased quotes. Won profit includes all wins.
        {profit.missing > 0 && ` ${profit.missing} ${profit.missing === 1 ? 'quote has' : 'quotes have'} no profit recorded.`}
      </p>}
      {wonValues?.notice ? <p className="mt-3 text-sm text-stone-600">{wonValues.notice}</p> : null}
      {wonValues && wonValues.without_date > 0 ? (
        <p className="mt-3 text-sm text-stone-600">Add win dates to {wonValues.without_date === 1 ? '1 won quote' : `${wonValues.without_date} won quotes`} to include them in monthly reporting.</p>
      ) : null}
      <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 p-5">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-red-600">Quote register</p>
            <h2 className="mt-1 text-xl font-black text-stone-950">{showClosedQuotes ? 'All quotes' : 'Open quotes'}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-semibold text-stone-700">
              <input type="checkbox" checked={showClosedQuotes} onChange={(event) => setShowClosedQuotes(event.target.checked)} className="h-4 w-4 accent-red-600" />
              Show closed quotes
            </label>
            <Link href="/#tasks" className="text-xs font-black text-red-600">View tasks and follow-ups →</Link>
          </div>
        </div>
        {quotes.some((quote) => quote.follow_up_sent_on === undefined) ? (
          <p className="border-b border-stone-200 px-5 py-3 text-sm text-amber-800">{QUOTE_ACTION_SETUP}</p>
        ) : null}
        {loading ? (
          <p className="p-6 text-sm font-bold text-stone-500">Loading quotes...</p>
        ) : visibleQuotes.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left">
              <thead className="bg-stone-50 text-[10px] font-black uppercase tracking-wide text-stone-500">
                <tr>
                  {['Customer', 'Quote no.', 'One-off', 'Subscription', ...(profit ? ['Profit / margin'] : []), 'Next chase', 'Follow up sent', 'Status', 'Delete'].map((label) => (
                    <th key={label} className="whitespace-nowrap px-3 py-3 first:pl-5">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleQuotes.map((quote) => {
                  const open = isOpenQuote(quote.status)
                  const disabled = savingId !== null
                  return (
                    <tr key={quote.id} className="border-t border-stone-100">
                      <td className="py-4 pl-5 pr-3 text-sm font-black text-stone-900">
                        {companyName(quote.companies)}
                        <span className="mt-1 block text-xs font-normal text-stone-600">{contactName(quote.contacts)}</span>
                      </td>
                      <td className="px-3 py-4 font-mono text-sm font-bold">
                        <Link href={'/quotes/' + quote.id} className="text-red-600 hover:underline">{quote.quote_number}</Link>
                      </td>
                      <td className="px-3 py-4 text-sm font-bold text-stone-800">{formatCurrency(quote.one_off_value, 2)}</td>
                      <td className="px-3 py-4 text-sm font-bold text-stone-800">{formatCurrency(quote.subscription_value, 2)}</td>
                      {profits.amounts && <td className="px-3 py-4 text-sm">
                        <ProfitEditor quote={quote} amount={profits.amounts[quote.id]} disabled={disabled}
                          saved={amount => setProfits(current => ({ amounts: { ...current.amounts, [quote.id]: amount } }))} />
                      </td>}
                      <td className={'whitespace-nowrap px-3 py-4 text-sm font-black ' + (open && quote.chase_due_date <= today ? 'text-red-600' : 'text-stone-700')}>
                        {formatShortDate(quote.chase_due_date)}
                      </td>
                      <td className="px-3 py-4">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={'Follow up sent for quote ' + quote.quote_number}
                            checked={Boolean(quote.follow_up_sent_on)}
                            disabled={disabled || !open || quote.follow_up_sent_on === undefined}
                            onChange={(event) => void setFollowUp(quote, event.currentTarget.checked)}
                            className="h-4 w-4 shrink-0 accent-red-600 disabled:opacity-50"
                          />
                          {quote.follow_up_sent_on ? <span className="whitespace-nowrap text-xs text-stone-600">{formatShortDate(quote.follow_up_sent_on)}</span> : null}
                        </div>
                      </td>
                      <td className="px-3 py-4">
                        <div className="flex min-w-max items-center gap-2">
                          {open ? (
                            <button type="button" onClick={() => void setStatus(quote, 'chased')} disabled={disabled} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-black text-white shadow-sm hover:bg-red-700 disabled:opacity-60">
                              {savingId === quote.id ? 'Saving...' : quote.status === 'chased' ? 'Chased again' : 'Mark chased'}
                            </button>
                          ) : null}
                          <select aria-label={'Status for quote ' + quote.quote_number} value={quote.status} onChange={(event) => void setStatus(quote, event.target.value)} disabled={disabled} className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-black text-stone-700 disabled:opacity-60">
                            {(quote.status === 'abandoned' ? [...statuses, 'abandoned'] : statuses).map((status) => <option key={status} value={status}>{status}</option>)}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-4">
                        <button type="button" disabled={disabled} onClick={() => void remove(quote)}
                          aria-label={'Delete quote ' + quote.quote_number} title="Delete quote"
                          className="rounded-lg p-2 text-red-700 hover:bg-red-50 disabled:opacity-50"><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-6 text-sm text-stone-500">{quotes.length ? 'No current quotes. Show closed quotes to view previous records.' : 'No quotes recorded.'}</p>
        )}
      </section>
    </section>
  </main>
}

function QuoteForm({ companies, contacts, deals, canManageProfit, onClose, onSaved }: {
  companies: Company[]; contacts: Contact[]; deals: Deal[]; canManageProfit: boolean
  onClose: () => void; onSaved: () => Promise<void>
}) {
  const today = quoteToday()
  const [companyId, setCompanyId] = useState('')
  const [reference, setReference] = useState('')
  const [oneOff, setOneOff] = useState('')
  const [subscription, setSubscription] = useState('')
  const [profit, setProfit] = useState('')
  const values = { one_off_value: Number(oneOff), subscription_value: Number(subscription) }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const matchingContacts = contacts.filter(contact => contact.company_id === companyId)
  const matchingDeals = deals.filter(deal => deal.company_id === companyId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const issuedOn = String(form.get('issued_on') || today)
    const dealId = form.get('deal_id')
    if (!reference.trim()) { setError('Enter a quote number.'); return }
    setSaving(true)
    setError('')
    try {
      await recordQuote({
        company_id: companyId,
        contact_id: String(form.get('contact_id')),
        ...(dealId ? { deal_id: String(dealId) } : {}),
        quote_number: reference.trim(),
        ...values,
        issued_on: issuedOn,
        chase_due_date: addBusinessDays(issuedOn, 5),
        notes: String(form.get('notes') || '').trim() || null,
      }, canManageProfit ? profit : '')
      await onSaved()
      onClose()
    } catch (e) { setError((e as Error).message); setSaving(false) }
  }

  const label = 'grid content-start gap-1.5 text-xs font-bold text-stone-600'
  return <section className="mb-6 rounded-2xl border border-red-200 bg-white p-5 shadow-lg">
    <div className="mb-5 flex items-start justify-between gap-5">
      <div>
        <h2 className="text-2xl font-black text-stone-950">Record existing quote</h2>
        <p className="mt-1 text-sm text-stone-500">The first follow-up is due five business days after issue.</p>
      </div>
      <button type="button" disabled={saving} onClick={onClose} className="text-sm font-bold text-stone-500">Close</button>
    </div>
    <form onSubmit={submit}>
      <fieldset disabled={saving} className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-4">
        <label className={label}>Customer
          <select required value={companyId} onChange={event => {
            setCompanyId(event.target.value)
            setReference('')
            setProfit('')
            setError('')
          }} className="form-input">
            <option value="">Choose customer</option>
            {companies.map(company => <option key={company.id} value={company.id}>{company.company_name}</option>)}
          </select>
        </label>
        <label className={label}>Contact
          <select key={companyId} required name="contact_id" disabled={!companyId} className="form-input">
            <option value="">Choose contact</option>
            {matchingContacts.map(contact => <option key={contact.id} value={contact.id}>{contactName(contact)}</option>)}
          </select>
        </label>
        <div className={label}>
          <QuoteNumber key={companyId} companyId={companyId} value={reference} change={setReference} className="form-input" />
        </div>
        <label className={label}>Issued on
          <input required name="issued_on" type="date" defaultValue={today} className="form-input" />
        </label>
        <label className={label}>One-off value (£)
          <input name="one_off_value" type="number" min="0" step="0.01" className="form-input"
            value={oneOff} onChange={event => setOneOff(event.target.value)} />
        </label>
        <label className={label}>Subscription value (£)
          <input name="subscription_value" type="number" min="0" step="0.01" className="form-input"
            value={subscription} onChange={event => setSubscription(event.target.value)} />
        </label>
        {canManageProfit && <ProfitField value={profit} change={setProfit} sales={firstBillValue(values)} />}
        {!!deals.length && <label className={label}>Opportunity
          <select key={companyId} name="deal_id" disabled={!companyId} className="form-input">
            <option value="">No linked opportunity</option>
            {matchingDeals.map(deal => <option key={deal.id} value={deal.id}>{deal.name}</option>)}
          </select>
        </label>}
        <label className={label + ' col-span-full'}>Notes (optional)
          <textarea name="notes" rows={2} className="form-input resize-y" />
        </label>
        <div className="col-span-full flex flex-wrap items-center justify-end gap-3">
          {error && <p role="alert" className="mr-auto text-sm font-bold text-red-700">{error}</p>}
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-bold text-stone-500">Cancel</button>
          <button className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-black text-white">{saving ? 'Saving…' : 'Record quote'}</button>
        </div>
      </fieldset>
    </form>
  </section>
}

async function loadQuotes() {
  const rows: Quote[] = []
  let columns = `${quoteColumns},${QUOTE_ACTION_COLUMNS}`
  for (;;) {
    const { data, error } = await supabase.from('quotes').select(columns)
      .order('chase_due_date').order('id').range(rows.length, rows.length + 499).overrideTypes<Quote[], { merge: false }>()
    if (columns !== quoteColumns && isMissingQuoteActionColumns(error)) {
      columns = quoteColumns
      continue
    }
    if (error) return { data: null, error }
    rows.push(...data)
    if (data.length < 500) return { data: rows, error: null }
  }
}

async function loadWonQuoteValues(): Promise<WonQuoteValues> {
  const { data, error } = await supabase.rpc('won_quote_values').single()
  if (!error && data) return data as WonQuoteValues

  const unavailable = { overall: null, this_month: null, without_date: 0, notice: 'Won quote values could not be loaded.' }
  if (error?.code !== 'PGRST202' && error?.code !== '42883') return unavailable

  let overall = 0
  let lastId: string | undefined
  while (true) {
    let query = supabase.from('quotes').select('id,one_off_value,subscription_value').eq('status', 'won').order('id').limit(100)
    if (lastId) query = query.gt('id', lastId)
    const { data: rows, error: queryError } = await query
    if (queryError) return unavailable
    if (!rows.length) break

    for (const quote of rows) overall += Number(quote.one_off_value ?? 0) + Number(quote.subscription_value ?? 0)
    lastId = rows.at(-1)?.id
  }
  return { overall, this_month: null, without_date: 0, notice: 'Apply docs/quote-win-values.sql in Supabase to enable monthly win reporting.' }
}

async function loadLinkableDeals() {
  const { error } = await supabase.from('quotes').select('deal_id').limit(0)
  if (error?.code === '42703') return { data: [], error: null }
  if (error) return { data: null, error }
  return supabase.from('deals').select('id,company_id,name,stage')
    .not('stage', 'in', '("won","lost","abandoned")').order('name')
}

function companyName(value: Quote['companies']) { const company = Array.isArray(value) ? value[0] : value; return company?.company_name ?? 'Customer' }
function contactName(value: Quote['contacts'] | Contact) { const contact = Array.isArray(value) ? value[0] : value; return `${contact?.first_name ?? ''} ${contact?.last_name ?? ''}`.trim() || 'Contact' }
function Metric({ label, value, urgent = false }: { label: string; value: string | number; urgent?: boolean }) { return <div className={`rounded-2xl border bg-white p-5 shadow-sm ${urgent ? 'border-red-300 ring-4 ring-red-50' : 'border-stone-200'}`}><p className="text-xs font-black uppercase tracking-wide text-stone-400">{label}</p><p className={`mt-3 text-3xl font-black ${urgent ? 'text-red-600' : 'text-stone-950'}`}>{value}</p></div> }
