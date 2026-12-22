'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { LockKeyhole, Plus } from 'lucide-react'
import { formatShortDate } from '@/lib/crm'
import { supabase } from '@/lib/supabaseClient'
import { warrantyToday, warrantyWeekEnd } from '@/lib/warrantyImportHelpers'

const kinds = ['Product', 'Service', 'Contract'] as const
type Item = {
  id: string
  kind: typeof kinds[number]
  name: string
  supplier: string | null
  expiry_date: string | null
  notes: string | null
}
const columns = 'id,kind,name,supplier,expiry_date,notes'
const button = 'rounded-xl border border-stone-200 px-3 py-2 text-sm font-bold hover:bg-stone-50 disabled:opacity-50'
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white hover:bg-red-700 disabled:opacity-50'

export default function InternalItems({ companyId }: { companyId: string }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const today = warrantyToday()
  const weekEnd = warrantyWeekEnd(today)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const rows: Item[] = []
      for (let offset = 0; ; offset += 100) {
        const result = await supabase.from('internal_company_items').select(columns).eq('company_id', companyId)
          .order('expiry_date', { nullsFirst: false }).order('id').range(offset, offset + 99)
          .abortSignal(controller.signal).returns<Item[]>()
        if (controller.signal.aborted) return
        if (result.error) {
          setError('Could not load internal items. Refresh to try again.')
          return
        }
        rows.push(...result.data)
        if (result.data.length < 100) break
      }
      setItems(rows)
      if (window.location.hash.startsWith('#internal-')) {
        requestAnimationFrame(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView())
      }
    }
    void load()
    return () => controller.abort()
  }, [companyId])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || busy) return
    const form = new FormData(event.currentTarget)
    const text = (field: string) => String(form.get(field) ?? '').trim()
    const fields = { kind: text('kind'), name: text('name'), supplier: text('supplier') || null,
      expiry_date: text('expiry_date') || null, notes: text('notes') || null }
    if (!fields.name) return setError('Enter an item name.')
    setBusy(true)
    setError('')
    const table = supabase.from('internal_company_items')
    const query = editing === 'new' ? table.insert({ ...fields, company_id: companyId })
      : table.update(fields).eq('company_id', companyId).eq('id', editing.id)
    const { data, error } = await query.select(columns).single<Item>()
    setBusy(false)
    if (error) return setError('This item could not be saved. Check the details and your access.')
    setItems(current => [...(current ?? []).filter(row => row.id !== data.id), data])
    setEditing(null)
  }

  async function remove(item: Item) {
    if (!window.confirm('Remove “' + item.name + '” and its expiry reminder?')) return
    setBusy(true)
    setError('')
    const { error } = await supabase.from('internal_company_items').delete()
      .eq('company_id', companyId).eq('id', item.id).select('id').single()
    setBusy(false)
    if (error) return setError('This item could not be removed. Refresh to check your access.')
    setItems(current => current?.filter(row => row.id !== item.id) ?? null)
  }

  const draft = editing === 'new' ? null : editing
  const sorted = [...(items ?? [])].sort((a, b) => {
    const rank = (date: string | null) => !date ? 2 : date < today ? 1 : 0
    return rank(a.expiry_date) - rank(b.expiry_date) ||
      (a.expiry_date ?? '').localeCompare(b.expiry_date ?? '') || a.name.localeCompare(b.name)
  })
  return (
    <section id="internal-items" className="mt-6 scroll-mt-24 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm" aria-labelledby="internal-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-stone-500"><LockKeyhole size={14} /> Admins only</p>
          <h2 id="internal-heading" className="text-xl font-black tracking-tight">Products, services &amp; contracts</h2>
          <p className="mt-1 text-sm text-stone-600">Dated items appear in Today from Monday through their expiry date.</p>
        </div>
        {!editing && items && <button className={primary} disabled={busy} onClick={() => { setError(''); setEditing('new') }}>
          <Plus size={16} /> Add item
        </button>}
      </div>
      {editing && <form onSubmit={save} className="mt-5 rounded-xl border border-stone-200 bg-stone-50 p-4">
        <fieldset disabled={busy} className="grid gap-4 text-sm font-bold md:grid-cols-2 lg:grid-cols-4">
          <legend className="mb-3 text-base font-black">{draft ? 'Edit item' : 'Add item'}</legend>
          <label>Type<select name="kind" className="form-input mt-1" defaultValue={draft?.kind}>
            {kinds.map(kind => <option key={kind}>{kind}</option>)}
          </select></label>
          <label>Name *<input name="name" className="form-input mt-1" required maxLength={200} defaultValue={draft?.name} /></label>
          <label>Supplier<input name="supplier" className="form-input mt-1" maxLength={200} defaultValue={draft?.supplier ?? ''} /></label>
          <label>Expiry date<input type="date" className="form-input mt-1" name="expiry_date" defaultValue={draft?.expiry_date ?? ''} /></label>
          <label className="col-span-full">Notes<textarea className="form-input mt-1" name="notes" maxLength={2000} rows={2} defaultValue={draft?.notes ?? ''} /></label>
          <div className="col-span-full flex justify-end gap-2">
            <button type="button" className={button} onClick={() => { setEditing(null); setError('') }}>Cancel</button>
            <button className={primary}>{busy ? 'Saving…' : 'Save item'}</button>
          </div>
        </fieldset>
      </form>}
      {error && <p role="alert" className="mt-4 text-sm font-bold text-red-700">{error}</p>}
      {!error && !items && <p className="mt-4 text-sm text-stone-500">Loading items…</p>}
      {!editing && items?.length === 0 && <p className="mt-5 border-t border-stone-100 pt-4 text-sm text-stone-500">No items recorded for this company.</p>}
      <ul className="mt-4 divide-y divide-stone-100">
        {sorted.map(item => {
          const date = item.expiry_date
          return <li key={item.id} id={'internal-' + item.id} className="flex scroll-mt-24 flex-wrap items-center gap-4 rounded-lg py-4 target:bg-amber-50 target:px-3">
            <div className="min-w-0 flex-1 basis-56 wrap-anywhere">
              <p className="text-xs font-bold text-stone-500">{item.kind}{item.supplier && ' · ' + item.supplier}</p>
              <p className="font-black">{item.name}</p>
              {item.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-stone-600">{item.notes}</p>}
            </div>
            <div className="text-sm font-bold">
              {date ? <time dateTime={date} className={date <= weekEnd ? 'text-red-700' : 'text-stone-700'}>
                {date === today ? 'Expires today' : (date < today ? 'Expired ' : 'Expires ') + formatShortDate(date)}
              </time> : <span className="font-normal text-stone-500">No expiry date</span>}
            </div>
            <div className="flex gap-2">
              <button className={button} disabled={busy || !!editing} onClick={() => {
                setError('')
                setEditing(item)
                document.getElementById('internal-items')?.scrollIntoView()
              }}>Edit</button>
              <button className={button + ' text-red-700'} disabled={busy || !!editing} onClick={() => remove(item)}>Remove</button>
            </div>
          </li>
        })}
      </ul>
    </section>
  )
}
