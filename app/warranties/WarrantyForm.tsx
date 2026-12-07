import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { validateWarrantyValues, WARRANTY_FIELDS, type WarrantyValues } from '@/lib/warrantyImportHelpers'
import WarrantyCustomerSelect, { type WarrantyCustomer } from './WarrantyCustomerSelect'

export function readWarrantyForm(form: HTMLFormElement): WarrantyValues {
  const data = new FormData(form)
  return Object.fromEntries(
    WARRANTY_FIELDS.map(({ key }) => [key, String(data.get(key) ?? '').trim()]),
  ) as WarrantyValues
}

export function WarrantyFields({
  values,
  correcting = false,
  disabled = false,
  customerField,
}: {
  values?: WarrantyValues
  correcting?: boolean
  disabled?: boolean
  customerField?: ReactNode
}) {
  const fieldsRef = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    fieldsRef.current?.querySelector<HTMLElement>('select, input')?.focus()
  }, [])

  return (
    <fieldset ref={fieldsRef} disabled={disabled} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {customerField}
      {WARRANTY_FIELDS.filter(({ key }) => (correcting || key !== 'sharepoint_id') && (!customerField || key !== 'customer_name')).map(({ key, label, required }) => (
        <label key={key} className={key === 'notes' ? 'sm:col-span-full' : undefined}>
          <span className="mb-1.5 block text-xs font-black text-stone-700">
            {label}{required ? ' *' : ''}
          </span>
          {key === 'notes' ? (
            <textarea name={key} defaultValue={values?.[key]} rows={2} className="form-input" />
          ) : (
            <input
              name={key}
              type={!correcting && key === 'expiry_date' ? 'date' : !correcting && key === 'owner_email' ? 'email' : 'text'}
              defaultValue={values?.[key]}
              placeholder={correcting && key === 'expiry_date' ? 'DD/MM/YYYY or YYYY-MM-DD' : undefined}
              required={required}
              className="form-input"
            />
          )}
        </label>
      ))}
    </fieldset>
  )
}

export function AddWarrantyForm({ onCancel, onSaved }: { onCancel: () => void; onSaved: () => void }) {
  const sourceKey = useRef<string | null>(null)
  const [customer, setCustomer] = useState<WarrantyCustomer | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !customer) return
    const { data, issues } = validateWarrantyValues({
      ...readWarrantyForm(event.currentTarget),
      customer_name: customer.company_name,
    })
    if (issues.length) {
      setError(issues.join(' '))
      return
    }

    setSaving(true)
    setError('')
    try {
      sourceKey.current ??= `manual:${crypto.randomUUID()}`
      const { error: saveError } = await supabase.from('warranties').upsert(
        { ...data, company_id: customer.id, source_key: sourceKey.current, updated_at: new Date().toISOString() },
        { onConflict: 'source_key' },
      )
      if (saveError) setError(saveError.message)
      else onSaved()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The warranty could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mb-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="mb-5 text-xl font-black text-stone-950">Add warranty</h2>
      <WarrantyFields disabled={saving} customerField={
        <WarrantyCustomerSelect customer={customer} disabled={saving} onChange={setCustomer} />
      } />
      {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-black text-stone-700 hover:bg-stone-100 disabled:opacity-50">
          Cancel
        </button>
        <button type="submit" disabled={saving || !customer} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white hover:bg-red-700 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save warranty'}
        </button>
      </div>
    </form>
  )
}

export function LinkWarrantyCustomerDialog({ warranty, onCancel, onSaved }: {
  warranty: { id: string; customer_name: string; product_name: string }
  onCancel: () => void
  onSaved: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [customer, setCustomer] = useState<WarrantyCustomer | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    return () => element.close()
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !customer) return
    setSaving(true)
    setError('')
    try {
      const { data, error } = await supabase.from('warranties')
        .update({ company_id: customer.id, updated_at: new Date().toISOString() })
        .eq('id', warranty.id)
        .or(`company_id.is.null,company_id.eq.${customer.id}`)
        .select('id')
        .maybeSingle()
      if (error) setError(error.message)
      else if (!data) setError('This warranty may have changed. Refresh the page and try again.')
      else onSaved()
    } catch {
      setError('The customer could not be linked. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="link-warranty-customer-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onCancel() }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-white p-0 shadow-2xl backdrop:bg-stone-950/45 backdrop:backdrop-blur-sm">
      <form onSubmit={save} className="p-6">
        <h2 id="link-warranty-customer-title" className="text-xl font-black text-stone-950">Link customer</h2>
        <p className="mb-4 mt-1 text-sm font-semibold text-stone-700">{warranty.customer_name} · {warranty.product_name}</p>
        <WarrantyCustomerSelect customer={customer} disabled={saving} onChange={setCustomer} />
        {error ? <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-black text-stone-700 hover:bg-stone-100 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={saving || !customer} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white hover:bg-red-700 disabled:opacity-50">{saving ? 'Saving…' : 'Link customer'}</button>
        </div>
      </form>
    </dialog>
  )
}
