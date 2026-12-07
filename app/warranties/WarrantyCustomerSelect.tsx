import { useEffect, useId, useState } from 'react'
import { customerCompanyFilter } from '@/lib/companyTags'
import { supabase } from '@/lib/supabaseClient'

export type WarrantyCustomer = {
  id: string
  company_name: string
  location: string | null
}

export default function WarrantyCustomerSelect({ customer, disabled, onChange, adHoc }: {
  customer: WarrantyCustomer | null
  disabled: boolean
  onChange: (customer: WarrantyCustomer | null) => void
  adHoc?: { selected: boolean; onSelect: () => void }
}) {
  const id = useId()
  const [customers, setCustomers] = useState<WarrantyCustomer[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadCustomers() {
      const rows: WarrantyCustomer[] = []
      const pageSize = 500
      try {
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from('companies')
            .select('id,company_name,location')
            .or(customerCompanyFilter)
            .order('company_name').order('id')
            .range(offset, offset + pageSize - 1)
            .abortSignal(controller.signal)
          if (controller.signal.aborted) return
          if (error) throw error
          rows.push(...data)
          if (data.length < pageSize) break
        }
        setCustomers(rows)
      } catch {
        if (!controller.signal.aborted) setError('Customers could not be loaded. Reopen the form to try again.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    void loadCustomers()
    return () => controller.abort()
  }, [])

  const term = search.trim().toLowerCase()
  const matchingCustomers = customers.filter(({ id, company_name, location }) =>
    id === customer?.id || `${company_name} ${location ?? ''}`.toLowerCase().includes(term),
  )

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-black text-stone-700">Customer *</label>
      {customers.length > 25 ? (
        <input type="search" aria-label="Filter customers" value={search} disabled={disabled}
          onChange={(event) => setSearch(event.currentTarget.value)} placeholder="Filter by name or location"
          className="form-input mb-2" />
      ) : null}
      <select id={id} required value={adHoc?.selected ? 'ad-hoc' : customer?.id ?? ''}
        disabled={disabled || (!adHoc && !loading && !customers.length)}
        onChange={(event) => {
          const value = event.currentTarget.value
          if (value === 'ad-hoc' && adHoc) adHoc.onSelect()
          else onChange(customers.find(({ id }) => id === value) ?? null)
        }}
        className="form-input">
        <option value="" disabled>{loading ? 'Loading customers…' : adHoc ? 'Select a customer or add ad-hoc' : 'Select a customer'}</option>
        {adHoc ? <option value="ad-hoc">Add ad-hoc warranty</option> : null}
        {matchingCustomers.map(({ id, company_name, location }) => (
          <option key={id} value={id}>{company_name}{location ? ` · ${location}` : ''}</option>
        ))}
      </select>
      {error ? <p role="alert" className="mt-2 text-xs font-semibold text-red-700">{error}</p> : null}
      {!loading && !error && !matchingCustomers.length ? (
        <p role="status" className="mt-2 text-xs text-stone-600">
          {customers.length ? 'No customers match this filter.' : 'No customer records are available.'}
        </p>
      ) : null}
    </div>
  )
}
