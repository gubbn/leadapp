import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { isValidEmail } from '@/lib/marketingImportHelpers'
import { supabase } from '@/lib/supabaseClient'
import { NO_WARRANTY_CUSTOMER, validateWarrantyValues, WARRANTY_FIELDS, type WarrantyValues } from '@/lib/warrantyImportHelpers'
import WarrantyCustomerSelect, { type WarrantyCustomer } from './WarrantyCustomerSelect'

type CompanyMatch = WarrantyCustomer & { domain: string | null; exact: boolean }
type NamedWarrantyResult = { status: 'saved' } | { status: 'review'; companies: CompanyMatch[] }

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
  contactEmailField,
}: {
  values?: WarrantyValues
  correcting?: boolean
  disabled?: boolean
  customerField?: ReactNode
  contactEmailField?: ReactNode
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
          ) : key === 'owner_email' && contactEmailField ? (
            contactEmailField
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

async function findCustomerEmail(companyId: string, signal: AbortSignal) {
  const pageSize = 100
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('contacts').select('email')
      .eq('company_id', companyId)
      .not('email', 'is', null)
      .neq('email', '')
      .order('last_name').order('first_name').order('id')
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal)
      .overrideTypes<{ email: string | null }[], { merge: false }>()
    if (error) throw error

    const email = data.find(({ email }) => isValidEmail(email))?.email
    if (email) return email.trim()
    if (data.length < pageSize) return ''
  }
}

export function AddWarrantyForm({ fixedCompany, onCancel, onSaved }: {
  fixedCompany?: Pick<WarrantyCustomer, 'id' | 'company_name'>
  onCancel: () => void
  onSaved: () => void
}) {
  const sourceKey = useRef<string | null>(null)
  const contactRequest = useRef<AbortController | null>(null)
  const companyMatchField = useRef<HTMLSelectElement>(null)
  const [selection, setSelection] = useState<WarrantyCustomer | 'ad-hoc' | null>(null)
  const [companyReview, setCompanyReview] = useState<{ matches: CompanyMatch[]; choice: string } | null>(null)
  const [contactEmail, setContactEmail] = useState<{ value: string; status: 'ready' | 'loading' | 'failed'; edited: boolean }>({
    value: '', status: fixedCompany ? 'loading' : 'ready', edited: false,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const loadingContactEmail = contactEmail.status === 'loading'
  const isAdHoc = !fixedCompany && selection === 'ad-hoc'
  const customer = selection === 'ad-hoc' ? null : selection
  const company = fixedCompany ?? customer
  const fixedCompanyId = fixedCompany?.id
  const canSave = Boolean(company || isAdHoc) && !saving && !loadingContactEmail
  const companyMatches = companyReview?.matches
  const hasExactMatch = companyMatches?.some(({ exact }) => exact)

  const fetchContactEmail = useCallback(async (companyId: string, signal: AbortSignal) => {
    try {
      const value = await findCustomerEmail(companyId, signal)
      if (!signal.aborted) setContactEmail({ value, status: 'ready', edited: false })
    } catch {
      if (!signal.aborted) setContactEmail({ value: '', status: 'failed', edited: false })
    }
  }, [])

  useEffect(() => {
    if (fixedCompanyId) {
      const controller = new AbortController()
      contactRequest.current = controller
      queueMicrotask(() => {
        if (!controller.signal.aborted) void fetchContactEmail(fixedCompanyId, controller.signal)
      })
    }
    return () => contactRequest.current?.abort()
  }, [fixedCompanyId, fetchContactEmail])

  useEffect(() => {
    if (companyMatches?.length) companyMatchField.current?.focus()
  }, [companyMatches])

  function loadContactEmail(companyId: string | null) {
    contactRequest.current?.abort()
    setContactEmail({ value: '', status: companyId ? 'loading' : 'ready', edited: false })
    if (!companyId) return

    const controller = new AbortController()
    contactRequest.current = controller
    void fetchContactEmail(companyId, controller.signal)
  }

  function selectCustomer(nextSelection: WarrantyCustomer | 'ad-hoc' | null) {
    setSelection(nextSelection)
    setCompanyReview(null)
    loadContactEmail(nextSelection === 'ad-hoc' ? null : nextSelection?.id ?? null)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave) return
    const values = readWarrantyForm(event.currentTarget)
    const { data, issues } = validateWarrantyValues({
      ...values,
      customer_name: company?.company_name ?? values.customer_name,
    }, { customerOptional: isAdHoc })
    if (issues.length) {
      setError(issues.join(' '))
      return
    }

    setSaving(true)
    setError('')
    try {
      sourceKey.current ??= `manual:${crypto.randomUUID()}`
      if (isAdHoc && data.customer_name) {
        const choice = companyReview?.choice
        const { data: response, error: saveError } = await supabase.rpc('save_named_ad_hoc_warranty', {
          p_source_key: sourceKey.current,
          p_warranty: data,
          p_company_id: choice && choice !== 'new' ? choice : null,
          p_reviewed_company_ids: companyReview?.choice === 'new' ? companyReview.matches.map(({ id }) => id) : null,
        })
        const result = response as NamedWarrantyResult | null

        if (saveError?.code === 'PGRST202') {
          setError('Apply the updated docs/warranty-customers.sql in Supabase to create or match companies for ad-hoc warranties.')
        } else if (saveError) {
          setError(saveError.message)
        } else if (result?.status === 'review') {
          setCompanyReview({ matches: result.companies, choice: '' })
        } else if (result?.status === 'saved') {
          onSaved()
        } else {
          setError('The warranty save could not be confirmed. Try again.')
        }
        return
      }

      const { error: saveError } = await supabase.from('warranties').upsert(
        {
          ...data,
          customer_name: data.customer_name || null,
          company_id: company?.id ?? null,
          ...(isAdHoc ? { is_ad_hoc: true } : {}),
          source_key: sourceKey.current,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'source_key' },
      )
      if (isAdHoc && saveError && ['PGRST204', '42703'].includes(saveError.code)) {
        setError('Apply the updated docs/warranty-customers.sql in Supabase to save ad-hoc warranties.')
      } else if (saveError) setError(saveError.message)
      else onSaved()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The warranty could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className={fixedCompany ? 'mt-5 border-t border-stone-200 pt-5' : 'mb-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm'}>
      <h2 className="mb-5 text-xl font-black text-stone-950">Add warranty</h2>
      <WarrantyFields
        disabled={saving}
        customerField={fixedCompany ? (
          <div>
            <p className="mb-1.5 text-xs font-black text-stone-700">Company</p>
            <p className="break-words rounded-xl bg-stone-50 px-3 py-2.5 text-sm font-semibold text-stone-900">{fixedCompany.company_name}</p>
          </div>
        ) : (
          <>
            <WarrantyCustomerSelect
              customer={customer}
              disabled={saving}
              onChange={selectCustomer}
              adHoc={{ selected: isAdHoc, onSelect: () => selectCustomer('ad-hoc') }}
            />
            <label hidden={!isAdHoc}>
              <span className="mb-1.5 block text-xs font-black text-stone-700">Customer or company (optional)</span>
              <input name="customer_name" disabled={!isAdHoc} className="form-input" onChange={() => {
                if (!companyReview) return
                setCompanyReview(null)
                if (!contactEmail.edited) loadContactEmail(null)
              }} />
            </label>
            {isAdHoc && companyReview ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 sm:col-span-full">
                <label className="block text-sm font-black text-stone-900">
                  Matching companies
                  <select ref={companyMatchField} required value={companyReview.choice} className="form-input mt-2"
                    onChange={(event) => {
                      const choice = event.currentTarget.value
                      setCompanyReview({ ...companyReview, choice })
                      if (contactEmail.edited) return
                      const match = companyReview.matches.find(({ id }) => id === choice)
                      loadContactEmail(match?.id ?? null)
                    }}>
                    <option value="" disabled>Choose a company</option>
                    {companyReview.matches.map(({ id, company_name, location, domain }) => (
                      <option key={id} value={id}>{[company_name, location, domain].filter(Boolean).join(' · ')}</option>
                    ))}
                    {!hasExactMatch ? <option value="new">Create a new company</option> : null}
                  </select>
                </label>
                <p role="status" className="mt-2 text-xs text-stone-700">
                  {hasExactMatch ? 'This company name already exists. Choose the correct record or edit the name.' : 'Check the matches before creating a new company.'}
                </p>
              </div>
            ) : null}
          </>
        )}
        contactEmailField={(
          <>
            <input
              name="owner_email"
              type="email"
              value={contactEmail.value}
              disabled={loadingContactEmail}
              placeholder={loadingContactEmail ? 'Loading contact email…' : undefined}
              onChange={(event) => setContactEmail({ value: event.currentTarget.value, status: 'ready', edited: true })}
              className="form-input"
            />
            {contactEmail.status === 'failed' ? (
              <span role="status" className="mt-1.5 block text-xs text-stone-600">Contact email could not be loaded. You can enter it manually.</span>
            ) : null}
          </>
        )}
      />
      {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-black text-stone-700 hover:bg-stone-100 disabled:opacity-50">
          Cancel
        </button>
        <button type="submit" disabled={!canSave} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white hover:bg-red-700 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save warranty'}
        </button>
      </div>
    </form>
  )
}

export function LinkWarrantyCustomerDialog({ warranty, onCancel, onSaved }: {
  warranty: { id: string; customer_name: string | null; product_name: string }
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
        .update({
          company_id: customer.id,
          ...(warranty.customer_name === null ? { customer_name: customer.company_name } : {}),
          updated_at: new Date().toISOString(),
        })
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
        <p className="mb-4 mt-1 text-sm font-semibold text-stone-700">{warranty.customer_name ?? NO_WARRANTY_CUSTOMER} · {warranty.product_name}</p>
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
