import { useEffect, useState } from 'react'
import { AddWarrantyForm } from '@/app/warranties/WarrantyForm'
import { formatShortDate } from '@/lib/crm'
import { supabase } from '@/lib/supabaseClient'
import { WARRANTY_STATUS_LABELS, type WarrantyStatus } from '@/lib/warrantyImportHelpers'

type CompanyWarranty = {
  id: string
  product_name: string
  warranty_type: string | null
  serial_number: string | null
  expiry_date: string
  notes: string | null
  action_status: WarrantyStatus
}

export default function CompanyWarranties({ companyId, companyName, onWarrantyAdded }: {
  companyId: string
  companyName: string
  onWarrantyAdded: () => void
}) {
  const [warranties, setWarranties] = useState<CompanyWarranty[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [addingWarranty, setAddingWarranty] = useState(false)
  const [warrantyAdded, setWarrantyAdded] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function loadWarranties() {
      const rows: CompanyWarranty[] = []
      const pageSize = 500
      try {
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from('warranties')
            .select('id,product_name,warranty_type,serial_number,expiry_date,notes,action_status')
            .eq('company_id', companyId)
            .order('expiry_date').order('id')
            .range(offset, offset + pageSize - 1)
            .abortSignal(controller.signal)
            .overrideTypes<CompanyWarranty[], { merge: false }>()
          if (controller.signal.aborted) return
          if (error) throw error
          rows.push(...data)
          if (data.length < pageSize) break
        }
        setWarranties(rows)
      } catch {
        if (!controller.signal.aborted) setLoadError(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    void loadWarranties()
    return () => controller.abort()
  }, [companyId, revision])

  function warrantySaved() {
    setAddingWarranty(false)
    setWarrantyAdded(true)
    setLoading(true)
    setLoadError(false)
    setRevision((current) => current + 1)
    onWarrantyAdded()
  }

  return (
    <section aria-labelledby="company-warranties-title" className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="company-warranties-title" className="text-xl font-black text-stone-950">Warranties</h2>
        <button type="button" aria-expanded={addingWarranty} disabled={addingWarranty} onClick={() => {
          setWarrantyAdded(false)
          setAddingWarranty(true)
        }} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-black text-white hover:bg-red-700 disabled:opacity-50">
          Add warranty
        </button>
      </div>
      {addingWarranty ? (
        <AddWarrantyForm fixedCompany={{ id: companyId, company_name: companyName }}
          onCancel={() => setAddingWarranty(false)} onSaved={warrantySaved} />
      ) : null}
      {warrantyAdded ? (
        <p role="status" className="mt-4 flex flex-wrap gap-x-2 text-sm font-semibold text-emerald-700">
          Warranty added. <a href="#maintenance-visits" className="text-red-700 underline">View maintenance visits</a>
        </p>
      ) : null}
      {loading ? (
        <p role="status" className="mt-4 text-sm text-stone-500">Loading warranties…</p>
      ) : loadError ? (
        <p role="alert" className="mt-4 text-sm font-semibold text-red-700">Warranties could not be loaded.</p>
      ) : warranties.length ? (
        <ul className="mt-4 divide-y divide-stone-100">
          {warranties.map((warranty) => (
            <li key={warranty.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:gap-6">
              <div className="min-w-0">
                <h3 className="break-words text-sm font-black text-stone-900">{warranty.product_name}</h3>
                <div className="flex flex-wrap gap-x-3 text-xs text-stone-600">
                  {warranty.warranty_type ? <span>{warranty.warranty_type}</span> : null}
                  {warranty.serial_number ? <span>Serial {warranty.serial_number}</span> : null}
                </div>
                {warranty.notes ? <p className="mt-1 break-words text-sm text-stone-600">{warranty.notes}</p> : null}
              </div>
              <div className="sm:text-right">
                <p className="text-sm font-bold text-stone-900">Expiry {formatShortDate(warranty.expiry_date)}</p>
                <p className="text-xs text-stone-600">{WARRANTY_STATUS_LABELS[warranty.action_status]}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-stone-500">This company has no linked warranties.</p>
      )}
    </section>
  )
}
