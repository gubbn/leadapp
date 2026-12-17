'use client'

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import AppHeader from '@/app/components/AppHeader'
import { formatCurrency, formatShortDate } from '@/lib/crm'
import { addBusinessDays, isMissingQuoteActionColumns, isOpenQuote, QUOTE_ACTION_COLUMNS, QUOTE_ACTION_SETUP, quoteToday, type QuoteActionDates } from '@/lib/quoteActions'
import { supabase } from '@/lib/supabaseClient'
import { saveQuoteFollowUp } from './saveQuoteFollowUp'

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
  const [companies, setCompanies] = useState<Company[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [showClosedQuotes, setShowClosedQuotes] = useState(false)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const today = quoteToday()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const [quotesResult, companiesResult, contactsResult, dealsResult, wonQuoteValues] = await Promise.all([
      loadQuotes(),
      supabase.from('companies').select('id,company_name').order('company_name'),
      supabase.from('contacts').select('id,first_name,last_name,company_id').eq('is_active', true).order('last_name'),
      loadLinkableDeals(),
      loadWonQuoteValues(),
    ])
    const firstError = [quotesResult.error, companiesResult.error, contactsResult.error, dealsResult.error].find(Boolean)
    if (firstError) setError(firstError.message)
    setQuotes((quotesResult.data ?? []) as Quote[])
    setWonValues(wonQuoteValues)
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

  const totals = useMemo(() => ({
    open: quotes.filter((quote) => isOpenQuote(quote.status)).length,
    due: quotes.filter((quote) => isOpenQuote(quote.status) && quote.chase_due_date <= today).length,
    oneOff: quotes.filter((quote) => isOpenQuote(quote.status)).reduce((sum, quote) => sum + Number(quote.one_off_value ?? 0), 0),
    subscriptions: quotes.filter((quote) => isOpenQuote(quote.status)).reduce((sum, quote) => sum + Number(quote.subscription_value ?? 0), 0),
  }), [quotes, today])

  async function setStatus(quote: Quote, status: string) {
    if (savingId) return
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
      .select(trackChase ? `status,chase_due_date,${QUOTE_ACTION_COLUMNS}` : 'status,chase_due_date')
      .single<Partial<Quote>>()

    if (saveError) {
      setError(saveError.message)
    } else {
      setQuotes((current) => current.map((item) => item.id === quote.id
        ? { ...item, ...data }
        : item))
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
    <section className="border-b border-stone-200 bg-gradient-to-br from-white via-stone-50 to-red-50"><div className="mx-auto max-w-7xl px-4 py-9"><div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-black uppercase tracking-wide text-red-700">Quote tracker</p><h1 className="mt-4 text-4xl font-black tracking-tight text-stone-950 md:text-5xl">Every quote has a next chase.</h1><p className="mt-4 max-w-2xl text-base leading-7 text-stone-600">Track commercial value, the customer contact and the five-working-day follow-up.</p></div><div className="flex flex-wrap items-center gap-3"><Link href="/quotes/builder" className="rounded-xl bg-red-600 px-5 py-3 text-sm font-black text-white shadow-sm hover:bg-red-700">Build a quote</Link><button onClick={() => setShowForm(true)} className="rounded-xl border border-stone-300 bg-white px-5 py-3 text-sm font-bold">Record existing quote</button></div></div></div></section>
    <section className="mx-auto max-w-7xl px-4 py-8">
      {error ? <p className="mb-6 rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p> : null}
      {showForm ? <QuoteForm companies={companies} contacts={contacts} deals={deals} onClose={() => setShowForm(false)} onSaved={load} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Open quotes" value={totals.open} /><Metric label="Follow-ups due" value={totals.due} urgent={totals.due > 0} /><Metric label="One-off value" value={formatCurrency(totals.oneOff)} /><Metric label="Subscription value" value={formatCurrency(totals.subscriptions)} /></div>
      <section className="mt-4 grid gap-4 sm:grid-cols-2" aria-label="Won quote values">
        <Metric label="Won quote value overall" value={wonValues?.overall == null ? '—' : formatCurrency(wonValues.overall, 2)} />
        <Metric label="Won quote value this month" value={wonValues?.this_month == null ? '—' : formatCurrency(wonValues.this_month, 2)} />
      </section>
      {wonValues?.notice ? <p className="mt-3 text-sm text-stone-600">{wonValues.notice}</p> : null}
      {wonValues && wonValues.without_date > 0 ? (
        <p className="mt-3 text-sm text-stone-600">Add win dates to {wonValues.without_date === 1 ? '1 won quote' : `${wonValues.without_date} won quotes`} to include them in monthly reporting.</p>
      ) : null}
      <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 p-5">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-red-600">Quote register</p>
            <h2 className="mt-1 text-xl font-black text-stone-950">Quotes and chases</h2>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-semibold text-stone-700">
              <input type="checkbox" checked={showClosedQuotes} onChange={(event) => setShowClosedQuotes(event.target.checked)} className="h-4 w-4 accent-red-600" />
              Show closed quotes
            </label>
            <Link href="/#tasks" className="text-xs font-black text-red-600">View Do next →</Link>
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
                  {['Customer', 'Contact', 'Quote no.', 'One-off', 'Subscription', 'Next chase', 'Follow up sent', 'Status'].map((label) => (
                    <th key={label} className="whitespace-nowrap px-5 py-3">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleQuotes.map((quote) => {
                  const open = isOpenQuote(quote.status)
                  const disabled = savingId !== null
                  return (
                    <tr key={quote.id} className="border-t border-stone-100">
                      <td className="px-5 py-4 text-sm font-black text-stone-900">{companyName(quote.companies)}</td>
                      <td className="px-5 py-4 text-sm text-stone-600">{contactName(quote.contacts)}</td>
                      <td className="px-5 py-4 font-mono text-sm font-bold">
                        <Link href={'/quotes/' + quote.id} className="text-red-600 hover:underline">{quote.quote_number}</Link>
                      </td>
                      <td className="px-5 py-4 text-sm font-bold text-stone-800">{formatCurrency(quote.one_off_value)}</td>
                      <td className="px-5 py-4 text-sm font-bold text-stone-800">{formatCurrency(quote.subscription_value)}</td>
                      <td className={'whitespace-nowrap px-5 py-4 text-sm font-black ' + (open && quote.chase_due_date <= today ? 'text-red-600' : 'text-stone-700')}>
                        {formatShortDate(quote.chase_due_date)}
                      </td>
                      <td className="px-5 py-4">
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
                      <td className="px-5 py-4">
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

function QuoteForm({ companies, contacts, deals, onClose, onSaved }: { companies: Company[]; contacts: Contact[]; deals: Deal[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const today = quoteToday()
  const [companyId, setCompanyId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const matchingContacts = contacts.filter((contact) => !companyId || contact.company_id === companyId)
  const matchingDeals = deals.filter((deal) => !companyId || deal.company_id === companyId)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const issuedOn = String(form.get('issued_on') || today)
    const dealId = form.get('deal_id')
    setSaving(true)
    setError('')
    const { error: saveError } = await supabase.from('quotes').insert({
      company_id: companyId,
      contact_id: String(form.get('contact_id')),
      ...(dealId ? { deal_id: String(dealId) } : {}),
      quote_number: String(form.get('quote_number')).trim(),
      one_off_value: Number(form.get('one_off_value') || 0),
      subscription_value: Number(form.get('subscription_value') || 0),
      issued_on: issuedOn,
      chase_due_date: addBusinessDays(issuedOn, 5),
      notes: String(form.get('notes') || '').trim() || null,
    })
    if (saveError) {
      setError(saveError.message)
      setSaving(false)
      return
    }
    await onSaved()
    onClose()
  }
  return <section className="mb-6 rounded-2xl border border-red-200 bg-white p-5 shadow-lg"><div className="mb-5 flex items-start justify-between gap-5"><div><p className="text-xs font-black uppercase tracking-wide text-red-600">New quote</p><h2 className="mt-1 text-2xl font-black text-stone-950">Set the chase while recording the quote.</h2><p className="mt-1 text-sm text-stone-500">The first follow-up is due five business days after issue.</p></div><button type="button" onClick={onClose} className="text-sm font-bold text-stone-400">Close</button></div><form onSubmit={submit} className="grid gap-4 md:grid-cols-2 lg:grid-cols-4"><select required value={companyId} onChange={(event) => setCompanyId(event.target.value)} className="form-input"><option value="">Choose customer</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.company_name}</option>)}</select><select required name="contact_id" disabled={!companyId} className="form-input"><option value="">Choose contact</option>{matchingContacts.map((contact) => <option key={contact.id} value={contact.id}>{contactName(contact)}</option>)}</select>{deals.length ? <select key={companyId} name="deal_id" disabled={!companyId} className="form-input"><option value="">No linked opportunity</option>{matchingDeals.map((deal) => <option key={deal.id} value={deal.id}>{deal.name}</option>)}</select> : null}<input required name="quote_number" className="form-input" placeholder="Quote number" /><input required name="issued_on" type="date" defaultValue={today} className="form-input" /><input name="one_off_value" type="number" min="0" step="0.01" className="form-input" placeholder="One-off value (£)" /><input name="subscription_value" type="number" min="0" step="0.01" className="form-input" placeholder="Subscription value (£)" /><textarea name="notes" rows={2} className="form-input resize-y md:col-span-2" placeholder="Notes (optional)" /><div className="flex items-center justify-end gap-3 lg:col-span-4">{error ? <p className="mr-auto text-xs font-bold text-red-600">{error}</p> : null}<button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-bold text-stone-500">Cancel</button><button disabled={saving} className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-black text-white">{saving ? 'Saving...' : 'Record quote'}</button></div></form></section>
}

async function loadQuotes() {
  const withActions = await supabase.from('quotes').select(`${quoteColumns},${QUOTE_ACTION_COLUMNS}`).order('chase_due_date')
  if (!isMissingQuoteActionColumns(withActions.error)) return withActions
  return supabase.from('quotes').select(quoteColumns).order('chase_due_date')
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
