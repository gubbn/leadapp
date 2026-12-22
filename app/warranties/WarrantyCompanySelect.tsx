import { useEffect, useId, useState } from 'react'
import { canManageInternalCompanies, customerCompanyFilter, hasInternalCompanyTag, warrantyCompanyFilter } from '@/lib/companyTags'
import { supabase } from '@/lib/supabaseClient'

export type WarrantyCompany = {
  id: string
  company_name: string
  location: string | null
}

type CompanyOption = WarrantyCompany & { tags: string[] | null }

export default function WarrantyCompanySelect({ company, disabled, onChange, adHoc }: {
  company: WarrantyCompany | null
  disabled: boolean
  onChange: (company: WarrantyCompany | null) => void
  adHoc?: { selected: boolean; onSelect: () => void }
}) {
  const id = useId()
  const [companies, setCompanies] = useState<CompanyOption[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadCompanies() {
      const rows: CompanyOption[] = []
      const pageSize = 500
      try {
        const allowed = await canManageInternalCompanies(supabase)
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from('companies')
            .select('id,company_name,location,tags')
            .or(allowed ? warrantyCompanyFilter : customerCompanyFilter)
            .order('company_name').order('id')
            .range(offset, offset + pageSize - 1)
            .abortSignal(controller.signal)
          if (controller.signal.aborted) return
          if (error) throw error
          rows.push(...data)
          if (data.length < pageSize) break
        }
        setCompanies(allowed ? rows : rows.filter(row => !hasInternalCompanyTag(row.tags)))
      } catch {
        if (!controller.signal.aborted) setError('Companies could not be loaded. Reopen the form to try again.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    void loadCompanies()
    return () => controller.abort()
  }, [])

  const term = search.trim().toLowerCase()
  const matchingCompanies = companies.filter(({ id, company_name, location }) =>
    id === company?.id || `${company_name} ${location ?? ''}`.toLowerCase().includes(term),
  )

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-black text-stone-700">Company *</label>
      {companies.length > 25 ? (
        <input type="search" aria-label="Filter companies" value={search} disabled={disabled}
          onChange={(event) => setSearch(event.currentTarget.value)} placeholder="Filter by name or location"
          className="form-input mb-2" />
      ) : null}
      <select id={id} required value={adHoc?.selected ? 'ad-hoc' : company?.id ?? ''}
        disabled={disabled || (!adHoc && !loading && !companies.length)}
        onChange={(event) => {
          const value = event.currentTarget.value
          if (value === 'ad-hoc' && adHoc) adHoc.onSelect()
          else onChange(companies.find(({ id }) => id === value) ?? null)
        }}
        className="form-input">
        <option value="" disabled>{loading ? 'Loading companies…' : adHoc ? 'Select a company or add ad-hoc' : 'Select a company'}</option>
        {adHoc ? <option value="ad-hoc">Add ad-hoc warranty</option> : null}
        {matchingCompanies.map(({ id, company_name, location, tags }) => (
          <option key={id} value={id}>{company_name}{location ? ` · ${location}` : ''}{hasInternalCompanyTag(tags) ? ' · Internal company' : ''}</option>
        ))}
      </select>
      {error ? <p role="alert" className="mt-2 text-xs font-semibold text-red-700">{error}</p> : null}
      {!loading && !error && !matchingCompanies.length ? (
        <p role="status" className="mt-2 text-xs text-stone-600">
          {companies.length ? 'No companies match this filter.' : 'No companies are available.'}
        </p>
      ) : null}
    </div>
  )
}
