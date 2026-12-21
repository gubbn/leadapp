'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import AppHeader from '@/app/components/AppHeader'
import { formatCurrency, formatShortDate } from '@/lib/crm'
import { appendLossReason, duplicateQuote, isOpenQuote, QUOTE_ACTION_SETUP, quoteToday, type QuoteActionDates } from '@/lib/quoteActions'
import { supabase } from '@/lib/supabaseClient'
import { saveQuoteFollowUp } from '../saveQuoteFollowUp'
import { confirmQuoteDeletion, deleteQuote, loadProfits } from '../quoteRegister'
import ProfitEditor from '../ProfitEditor'
import LossReasonDialog from '../LossReasonDialog'
import WonQuoteDialog from '../WonQuoteDialog'
import QuoteNurture from './QuoteNurture'
import QuoteProducts from './QuoteProducts'

type Company = { id: string; company_name: string }
type Contact = { id: string; first_name: string | null; last_name: string | null; company_id: string | null }
type Deal = { id: string; name: string; company_id: string; stage: string }
type Quote = QuoteActionDates & {
  id: string
  company_id: string
  contact_id: string
  deal_id?: string | null
  quote_number: string
  one_off_value: number
  subscription_value: number
  chase_due_date: string
  status: string
  won_on?: string | null
  notes: string | null
  updated_at: string
  nurture_enabled: boolean
  nurture_steps: Record<string, { days: number; subject: string; body: string }>
  lost_at: string | null
  companies: Company | Company[] | null
}

const statuses = ['issued', 'chased', 'won', 'lost', 'withdrawn']

export default function QuoteDetailPage() {
  const params = useParams()
  const router = useRouter()
  const quoteId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? '')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [profits, setProfits] = useState<Awaited<ReturnType<typeof loadProfits>>>({ amounts: null })
  const [contacts, setContacts] = useState<Contact[]>([])
  const [deals, setDeals] = useState<Deal[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [status, setStatus] = useState('')
  const [askingLoss, setAskingLoss] = useState(false)
  const [wonId, setWonId] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [lossReason, setLossReason] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const quoteResult = await supabase.from('quotes').select('*,companies(id,company_name)').eq('id', quoteId).single()
    if (quoteResult.error) { setError(quoteResult.error.message); setLoading(false); return }
    const loadedQuote = quoteResult.data as Quote
    const [contactsResult, dealsResult, profitResult] = await Promise.all([
      supabase.from('contacts').select('id,first_name,last_name,company_id').eq('company_id', loadedQuote.company_id)
        .or(`is_active.eq.true,id.eq.${loadedQuote.contact_id}`).order('last_name'),
      loadedQuote.deal_id === undefined ? null :
        supabase.from('deals').select('id,name,company_id,stage').eq('company_id', loadedQuote.company_id).order('updated_at', { ascending: false }),
      loadProfits(loadedQuote.id),
    ])
    const childError = contactsResult.error || dealsResult?.error
    if (childError) setError(childError.message)
    setQuote(loadedQuote)
    setStatus(loadedQuote.status)
    setNotes(loadedQuote.notes ?? '')
    setLossReason('')
    setAskingLoss(false)
    setProfits(profitResult)
    setContacts((contactsResult.data ?? []) as Contact[])
    setDeals((dealsResult?.data ?? null) as Deal[] | null)
    setLoading(false)
  }, [quoteId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!quote || saving) return
    const form = new FormData(event.currentTarget)
    const wonOn = form.get('won_on')
    const now = new Date()
    setSaving(true); setError(''); setSuccess('')
    const payload = {
      contact_id: String(form.get('contact_id')),
      ...(form.has('deal_id') ? { deal_id: String(form.get('deal_id') || '') || null } : {}),
      quote_number: String(form.get('quote_number') || '').trim(),
      one_off_value: Number(form.get('one_off_value') || 0),
      subscription_value: Number(form.get('subscription_value') || 0),
      issued_on: String(form.get('issued_on')),
      chase_due_date: String(form.get('chase_due_date')),
      status,
      ...(status === 'won' && typeof wonOn === 'string' && wonOn && wonOn !== quote.won_on ? { won_on: wonOn } : {}),
      ...(status === 'chased' && quote.status !== 'chased' && quote.last_chased_on !== undefined
        ? { last_chased_on: quoteToday(now) }
        : {}),
      notes: String(form.get('notes') || '').trim() || null,
      updated_at: now.toISOString(),
    }
    const { data, error: saveError } = await supabase.from('quotes').update(payload)
      .eq('id', quote.id).eq('updated_at', quote.updated_at).select('id,status').maybeSingle()
    if (saveError) setError(saveError.code === '23505' ? duplicateQuote : saveError.message)
    else if (!data) setError('This quote has changed. Copy your edits and refresh the page before saving again.')
    else {
      setSuccess('Quote updated.')
      if (data.status === 'won' && quote.status !== 'won') setWonId(quote.id)
      await load()
    }
    setSaving(false)
  }

  async function setFollowUp(checked: boolean) {
    if (!quote || saving || quote.follow_up_sent_on === undefined) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const { data, error: saveError } = await saveQuoteFollowUp(quote.id, quote.follow_up_sent_on, checked)
      if (saveError) setError(saveError.message)
      else if (data) setQuote((current) => current?.id === quote.id ? { ...current, ...data } : current)
    } finally {
      setSaving(false)
    }
  }

  const company = quote ? (Array.isArray(quote.companies) ? quote.companies[0] : quote.companies) : null
  const linkedDeal = deals?.find((deal) => deal.id === quote?.deal_id)

  async function remove() {
    if (!quote || saving || !confirmQuoteDeletion(quote.quote_number, company?.company_name ?? 'this customer')) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      await deleteQuote(quote)
      router.replace('/quotes')
    } catch (e) { setError((e as Error).message); setSaving(false) }
  }

  return <main className="min-h-screen bg-stone-100 text-stone-900">
    <AppHeader />
    {wonId === quoteId && <WonQuoteDialog quoteId={quoteId} close={() => setWonId(null)} />}
    <section className="border-b border-stone-200 bg-gradient-to-br from-white via-stone-50 to-red-50"><div className="mx-auto max-w-5xl px-4 py-10"><Link href="/quotes" className="text-sm font-black text-red-600">← Back to quotes</Link><p className="mt-6 text-xs font-black uppercase tracking-[0.18em] text-red-600">Quote record</p><h1 className="mt-2 text-4xl font-black tracking-tight text-stone-950">{quote?.quote_number ?? 'Quote'}</h1>{company ? <Link href={`/companies/${company.id}`} className="mt-3 inline-block text-sm font-bold text-stone-500 hover:text-red-600">{company.company_name}</Link> : null}</div></section>
    <section className="mx-auto max-w-5xl px-4 py-8">
      {error ? <p className="mb-5 rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p> : null}
      {success ? <p className="mb-5 rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-700">{success}</p> : null}
      {loading ? <p className="rounded-2xl bg-white p-8 text-sm font-bold text-stone-500">Loading quote…</p> : quote ? <>
        {askingLoss && <LossReasonDialog number={quote.quote_number} editing cancel={() => setAskingLoss(false)}
          confirm={reason => {
            setLossReason(reason)
            setStatus('lost')
            setAskingLoss(false)
          }} />}
        <div className={'grid gap-4 ' + (profits.amounts ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3')}>
          <Metric label="Total value" value={formatCurrency(Number(quote.one_off_value) + Number(quote.subscription_value))} />
          <Metric label="Next chase" value={formatShortDate(quote.chase_due_date)} />
          <Metric label="Status" value={quote.status} />
          {profits.amounts && <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <p className="mb-3 text-xs font-black uppercase tracking-wide text-stone-500">
              {quote.status === 'won' ? 'Won profit' : 'Profit forecast'} · Admin
            </p>
            <div className="text-xl"><ProfitEditor quote={quote} amount={profits.amounts[quote.id]} disabled={saving}
              saved={amount => setProfits({ amounts: { [quote.id]: amount } })} /></div>
          </div>}
        </div>
        {profits.notice && <p className="mt-3 text-sm text-amber-800">{profits.notice}</p>}
        {quote.status === 'won' && <button type="button" onClick={() => setWonId(quote.id)}
          className="mt-4 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold hover:border-red-500">
          Customer onboarding →
        </button>}
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <label className="flex items-center gap-2 text-sm font-black text-stone-900">
            <input type="checkbox" checked={Boolean(quote.follow_up_sent_on)} disabled={saving || !isOpenQuote(quote.status) || quote.follow_up_sent_on === undefined}
              onChange={(event) => void setFollowUp(event.currentTarget.checked)} className="h-4 w-4 accent-red-600 disabled:opacity-50" />
            Follow up sent
          </label>
          <p className="mt-2 text-sm text-stone-600">
            {quote.follow_up_sent_on
              ? `Sent ${formatShortDate(quote.follow_up_sent_on)}. Next chase ${formatShortDate(quote.chase_due_date)}.`
              : 'Confirm they received the quote and ask if they have any questions. Tick once sent to schedule the chase in seven days.'}
          </p>
          {quote.follow_up_sent_on === undefined ? <p className="mt-2 text-sm text-amber-800">{QUOTE_ACTION_SETUP}</p> : null}
        </section>
        {profits.amounts && <QuoteProducts key={quote.id} quote={quote} disabled={saving} />}
        <form onSubmit={save} className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[0.18em] text-red-600">Commercial details</p><h2 className="mt-1 text-2xl font-black text-stone-950">Edit quote</h2></div>{linkedDeal ? <Link href={`/sales/${linkedDeal.id}`} className="rounded-xl bg-stone-950 px-4 py-2 text-xs font-black text-white">Open opportunity →</Link> : null}</div>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <Field label="Quote number"><input required name="quote_number" defaultValue={quote.quote_number} className="form-input" /></Field>
            <Field label="Status">
              <select name="status" value={status} disabled={saving} className="form-input" onChange={event => {
                const next = event.target.value
                if (next === 'lost' && quote.status !== 'lost') { setAskingLoss(true); return }
                setLossReason('')
                setStatus(next)
              }}>
                {(quote.status === 'abandoned' ? [...statuses, 'abandoned'] : statuses).map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </Field>
            {quote.status === 'won' && quote.won_on !== undefined ? (
              <Field label="Won on"><input key={quote.won_on ?? 'undated'} name="won_on" type="date" max={quoteToday()} defaultValue={quote.won_on ?? ''} className="form-input" /></Field>
            ) : null}
            <Field label="Contact"><select required name="contact_id" defaultValue={quote.contact_id} className="form-input">{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contactName(contact)}</option>)}</select></Field>
            {deals ? <Field label="Opportunity"><select name="deal_id" defaultValue={quote.deal_id ?? ''} className="form-input"><option value="">No linked opportunity</option>{deals.map((deal) => <option key={deal.id} value={deal.id}>{deal.name} · {deal.stage}</option>)}</select></Field> : null}
            <Field label="One-off value (£)"><input name="one_off_value" type="number" min="0" step="0.01" defaultValue={quote.one_off_value} className="form-input" /></Field>
            <Field label="Subscription value (£)"><input name="subscription_value" type="number" min="0" step="0.01" defaultValue={quote.subscription_value} className="form-input" /></Field>
            {profits.amounts && <p className="text-xs text-stone-600 md:col-span-2">
              Edit the items in <a className="font-bold text-red-700 hover:underline" href="#products">Products &amp; services</a> to update customer revenue.
              The quote totals, notes and forecast are saved separately.
            </p>}
            <Field label="Issued on"><input required name="issued_on" type="date" defaultValue={quote.issued_on} className="form-input" /></Field>
            <Field label="Next chase"><input key={quote.chase_due_date} required name="chase_due_date" type="date" defaultValue={quote.chase_due_date} className="form-input" /></Field>
            <label className="block md:col-span-2">
              <span className="mb-1.5 block text-xs font-black uppercase tracking-wide text-stone-500">Notes</span>
              <textarea name="notes" rows={5} value={appendLossReason(notes, lossReason) ?? ''} className="form-input resize-y"
                onChange={event => { setLossReason(''); setNotes(event.target.value) }} />
            </label>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <button type="button" disabled={saving} onClick={remove} className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">
              <Trash2 size={16} /> Delete quote
            </button>
            <button disabled={saving} className="rounded-xl bg-red-600 px-5 py-3 text-sm font-black text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save quote'}</button>
          </div>
        </form>
        {typeof quote.nurture_enabled === 'boolean' ? <QuoteNurture key={quote.id} quoteId={quote.id} enabled={quote.nurture_enabled}
          settings={quote.nurture_steps ?? {}} status={quote.status} lostAt={quote.lost_at} /> : null}
      </> : <p className="rounded-2xl bg-white p-8 text-sm font-bold text-stone-500">Quote not found.</p>}
    </section>
  </main>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block"><span className="mb-1.5 block text-xs font-black uppercase tracking-wide text-stone-500">{label}</span>{children}</label> }
function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><p className="text-xs font-black uppercase tracking-wide text-stone-400">{label}</p><p className="mt-3 text-2xl font-black capitalize text-stone-950">{value}</p></div> }
function contactName(contact: Contact) { return `${contact.first_name ?? ''} ${contact.last_name ?? ''}`.trim() || 'Contact' }
