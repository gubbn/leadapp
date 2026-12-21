'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ListFilter, Plus, Save, ShoppingBag, Trash2 } from 'lucide-react'
import AppHeader from '@/app/components/AppHeader'
import { supabase } from '@/lib/supabaseClient'
import { addBusinessDays, parseProfit, profitError } from '@/lib/quoteActions'
import QuoteNumber from '../QuoteNumber'
import { issueBuilderQuote } from './issue'
import { calculate, customerCopy, newLine, readyToIssue, recommendations, stale, unitPrice, type Catalogue, type Draft, type Line } from '@/lib/quoteBuilder'
import { field, label, primary, secondary, type Sources } from './Assist'
import { EditLine, numeric, Picker } from './Lines'
import { Preview, Summary, trackerNotes } from './Summary'
import Terms from './Terms'

type Company = { id: string; company_name: string }
type Contact = { id: string; company_id: string; first_name: string | null; last_name: string | null }
type Deal = { id: string; company_id: string; name: string }
type Saved = { id: string; updated_at: string; content: Draft }
const emptyCatalogue = { products: [], rates: { device: null, day: null, multiplier: null, vat: 20 } }

function contactName(person?: Contact) {
  return person ? [person.first_name, person.last_name].filter(Boolean).join(' ') || 'Contact' : ''
}

async function loadCompanies() {
  const companies: Company[] = []
  for (;;) {
    const start = companies.length
    const result = await supabase.from('companies').select('id,company_name').order('company_name').order('id').range(start, start + 499)
    if (result.error) throw Error(result.error.message)
    companies.push(...result.data)
    if (result.data.length < 500) return companies
  }
}

export default function Builder({ catalogue, today, sources, internal, canManageProfit }: {
  catalogue: Catalogue | null; today: string; sources: Sources; internal: boolean; canManageProfit: boolean
}) {
  const router = useRouter()
  const { products, rates } = catalogue ?? emptyCatalogue
  const blank: Draft = { company: '', contact: '', deal: '', reference: '', date: today, vat: rates.vat, lines: [], message: '' }
  const [draft, setDraft] = useState<Draft>(blank)
  const [companies, setCompanies] = useState<Company[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [drafts, setDrafts] = useState<Saved[]>([])
  const [saved, setSaved] = useState<Saved | null>(null)
  const [draftWarning, setDraftWarning] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [profitOverride, setProfitOverride] = useState<string>()
  const company = companies.find(c => c.id === draft.company)
  const people = contacts.filter(c => c.company_id === draft.company)
  const opportunities = deals.filter(d => d.company_id === draft.company)
  const contact = people.find(c => c.id === draft.contact)
  const totals = calculate(draft)
  const calculatedProfit = totals.errors.length || totals.first.profit === null ? '' : (totals.first.profit / 100).toFixed(2)
  const profit = canManageProfit ? profitOverride ?? calculatedProfit : ''
  const copy = customerCopy(draft, totals)
  const extra = recommendations(draft.lines, products)
  const checks = draft.lines.filter(l => stale(l.checked, today)).length

  useEffect(() => {
    if (!('BroadcastChannel' in window)) return
    const channel = new BroadcastChannel('compass-price-list')
    channel.onmessage = () => router.refresh()
    return () => channel.close()
  }, [router])

  useEffect(() => {
    let current = true
    loadCompanies().then(rows => { if (current) setCompanies(rows) })
      .catch(e => { if (current) setError(e.message) })
    void supabase.from('quote_drafts').select('id,updated_at,content').order('updated_at', { ascending: false })
      .then(({ data, error }) => {
        if (!current) return
        if (error) setDraftWarning('Draft storage unavailable. Check docs/quote-builder.sql in Supabase. You can still build and print.')
        else setDrafts(data as Saved[])
      })
    return () => { current = false }
  }, [])

  useEffect(() => {
    if (!draft.company) return
    let current = true
    void Promise.all([
      supabase.from('contacts').select('id,company_id,first_name,last_name').eq('company_id', draft.company).eq('is_active', true).order('last_name'),
      supabase.from('deals').select('id,company_id,name').eq('company_id', draft.company).not('stage', 'in', '("won","lost","abandoned")').order('name'),
    ]).then(([people, links]) => {
      if (!current) return
      if (people.error) setError(people.error.message)
      setContacts(people.data ?? [])
      setDeals(links.data ?? [])
    })
    return () => { current = false }
  }, [draft.company])

  useEffect(() => {
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function change(patch: Partial<Draft>) {
    setDraft(d => ({ ...d, ...patch }))
    setDirty(true)
    setError('')
  }

  function open(next: Saved | null) {
    if (dirty && !window.confirm('Discard unsaved changes?')) return
    setProfitOverride(undefined)
    setSaved(next)
    const content = next?.content ?? blank
    setDraft(internal ? content : { ...content, lines: content.lines.map(line => ({
      ...line, sell: unitPrice(line), pricing: line.pricing === 'offer' ? 'offer' : 'fixed',
      cost: null, multiplier: null, sku: '', supplier: '', stock: '',
    })) })
    setDirty(false)
    setError('')
  }

  async function deleteDraft() {
    if (!saved || busy || !window.confirm(`Delete draft ${saved.content.reference || 'without a number'} and discard any unsaved changes? Issued quotes will stay in the register.`)) return
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.from('quote_drafts').delete()
        .eq('id', saved.id).eq('updated_at', saved.updated_at).select('id').maybeSingle()
      if (error) throw Error(error.message)
      if (!data) throw Error('This draft changed elsewhere. Reload the page before deleting it.')
      setDrafts(current => current.filter(d => d.id !== saved.id))
      setDraft(blank)
      setProfitOverride(undefined)
      setSaved(null)
      setDirty(false)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  function add(line: Line) {
    const item = internal ? { ...line, multiplier: line.multiplier ?? rates.multiplier } : line
    change({ lines: [...draft.lines, item] })
  }

  async function save() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const table = supabase.from('quote_drafts')
      const query = saved
        ? table.update({ content: draft, updated_at: new Date().toISOString() }).eq('id', saved.id).eq('updated_at', saved.updated_at)
        : table.insert({ content: draft })
      const { data, error } = await query.select('id,updated_at,content').maybeSingle<Saved>()
      if (error) throw Error(error.message)
      if (!data) throw Error('This draft has changed elsewhere. Reload it before saving again.')
      setDrafts(current => [data, ...current.filter(d => d.id !== data.id)])
      setSaved(data)
      setDirty(false)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function record() {
    if (busy || !company || !contact || !copy || !readyToIssue(copy, company.company_name, contactName(contact))) return
    if (draft.deal && !opportunities.some(d => d.id === draft.deal)) {
      setError('Choose an open opportunity or remove the link.')
      return
    }
    if (!window.confirm(`Record ${copy.reference} for ${company.company_name} as issued? This starts follow-up tracking. The products will appear in customer revenue when the quote is won.`)) return
    setBusy(true)
    setError('')
    try {
      const result = await issueBuilderQuote({
        company_id: company.id, contact_id: contact.id, ...(draft.deal ? { deal_id: draft.deal } : {}),
        quote_number: copy.reference, issued_on: copy.date, chase_due_date: addBusinessDays(copy.date, 5),
        one_off_value: totals.once.net / 100, subscription_value: totals.monthly.net / 100,
        notes: trackerNotes(copy),
      }, profit, totals.rows.map(({ line, price }) => ({
        productId: line.productId, name: line.name.trim(), quantity: line.quantity,
        cost: line.cost, price: price!, term: line.term,
      })))
      if (!result.id) throw Error(result.error)
      setDirty(false)
      router.push('/quotes/' + result.id)
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  if (preview && copy) return <Preview {...{ copy, busy, error, checks, record }} company={company?.company_name ?? ''}
    contact={contactName(contact)} back={() => { setPreview(false); setError('') }} />

  return <>
    <div className="hidden print:block">
      {copy && company && contact && readyToIssue(copy, company.company_name, contactName(contact))
        ? <Preview {...{ copy, busy, error, checks, record }} company={company.company_name}
            contact={contactName(contact)} back={() => setPreview(false)} />
        : <p>Complete the quote and choose a terms variant before printing.</p>}
    </div>
    <main className="min-h-screen text-stone-900 print:hidden">
    <AppHeader />
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-9">
      <div className="flex items-center justify-between">
        <Link href="/quotes" onClick={e => { if (dirty && !window.confirm('Discard unsaved changes?')) e.preventDefault() }}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-600"><ArrowLeft size={15} /> Quotes</Link>
        {internal && <Link href="/quotes/prices" target="_blank" rel="noopener" className="inline-flex items-center gap-2 text-sm font-bold text-red-700"><ListFilter size={16} /> Price list ↗</Link>}
      </div>
      <div className="mb-6 mt-3 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Quote builder</h1>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <select aria-label="Open draft" disabled={busy} className={field + ' flex-1 sm:w-52! sm:flex-none'} value={saved?.id ?? ''}
            onChange={e => open(drafts.find(d => d.id === e.target.value) ?? null)}>
            <option value="">My drafts ({drafts.length})</option>
            {drafts.map(d => <option key={d.id} value={d.id}>{d.content.reference || 'Draft'} · {companies.find(c => c.id === d.content.company)?.company_name ?? d.updated_at.slice(0, 10)}</option>)}
          </select>
          {saved && <button className={secondary + ' text-red-700!'} disabled={busy} onClick={deleteDraft}><Trash2 size={15} /> Delete draft</button>}
          <button className={secondary} disabled={busy} onClick={() => open(null)}><Plus size={15} /> New</button>
          <button className={primary} disabled={!!draftWarning || busy || !dirty} onClick={save}><Save size={15} /> {busy ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save draft'}</button>
        </div>
      </div>
      {!catalogue && <p role="alert" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Price book unavailable. Import the recalculated workbook on the server with npm run quotes:import. Custom lines are available.</p>}
      {draftWarning && <p className="mb-4 text-sm text-amber-800">{draftWarning}</p>}
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <fieldset disabled={busy} className="grid min-w-0 gap-5">
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-bold">Quote details</h2>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-6">
              <label className={label + ' col-span-2 sm:col-span-3'}>Customer
                <select className={field} value={draft.company} onChange={e => {
                  setProfitOverride(undefined)
                  change({ company: e.target.value, contact: '', deal: '', reference: '' })
                }}>
                  <option value="">Choose a company</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.company_name}</option>)}
                </select></label>
              <label className={label + ' col-span-2 sm:col-span-3'}>Contact
                <select className={field} disabled={!company} value={draft.contact} onChange={e => change({ contact: e.target.value })}>
                  <option value="">Choose a contact</option>
                  {people.map(c => <option key={c.id} value={c.id}>{contactName(c)}</option>)}
                </select></label>
              <div className={label + ' col-span-2'}>
                <QuoteNumber key={draft.company} companyId={draft.company} className={field} value={draft.reference}
                  change={reference => change({ reference })} />
              </div>
              <label className={label + ' sm:col-span-2'}>Issue date
                <input className={field} type="date" value={draft.date} onChange={e => change({ date: e.target.value })} /></label>
              <label className={label + ' sm:col-span-2'}>VAT (%)
                <input className={field} type="number" min="0" max="100" step="0.01" value={draft.vat ?? ''} onChange={e => change({ vat: numeric(e.target.value) })} /></label>
              {(opportunities.length > 0 || draft.deal) && <label className={label + ' col-span-full'}>Opportunity
                <select className={field} value={draft.deal} onChange={e => change({ deal: e.target.value })}>
                  <option value="">No linked opportunity</option>
                  {draft.deal && !opportunities.some(d => d.id === draft.deal) && <option value={draft.deal}>Unavailable opportunity</option>}
                  {opportunities.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select></label>}
            </div>
          </section>
          <section className="grid min-w-0 gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-bold">Items <span className="ml-1 rounded-full bg-stone-100 px-2 py-1 text-xs">{draft.lines.length}</span></h2>
            <Picker internal={internal} catalogue={catalogue ?? emptyCatalogue} add={add} />
            {!draft.lines.length && <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-7 text-center text-sm text-stone-600">
              <ShoppingBag size={23} /><strong>Choose a product or add a custom line</strong>
              <p>Include installation and freight for hardware.</p>
            </div>}
            {totals.rows.map(({ line, net, profit }) => <EditLine key={line.key} {...{ line, net, profit, sources, today, internal }}
              product={products.find(p => p.id === line.productId)}
              update={patch => change({ lines: draft.lines.map(l => l.key === line.key ? { ...l, ...patch } : l) })}
              remove={() => change({ lines: draft.lines.filter(l => l.key !== line.key) })} />)}
            {!!extra.length && <div className="grid justify-items-start gap-1.5 rounded-lg bg-stone-50 p-3 text-sm">
              <h3 className="text-xs font-bold text-stone-600">Also recommended</h3>
              {extra.map(({ name, item }) => item
                ? <button key={name} className="text-left font-bold text-red-700" onClick={() => add(newLine(item))}>+ {name}</button>
                : <span key={name}>{name}</span>)}
            </div>}
            <label className={label}>Customer message
              <textarea className={field} rows={3} maxLength={3000} placeholder="Scope, assumptions or a message for the customer" value={draft.message} onChange={e => change({ message: e.target.value })} /></label>
          </section>
          <Terms value={draft.terms} choose={terms => change({ terms })} />
        </fieldset>
        <Summary internal={internal} totals={totals} checks={checks}
          forecast={canManageProfit ? { value: profit, manual: profitOverride !== undefined, change: setProfitOverride } : undefined}
          preview={() => {
            if (parseProfit(profit) === undefined) { setError(profitError); window.scrollTo(0, 0); return }
            setPreview(true); setError(''); window.scrollTo(0, 0)
          }} />
      </div>
    </div>
    </main>
  </>
}
