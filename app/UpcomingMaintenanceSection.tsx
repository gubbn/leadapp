import Link from 'next/link'
import { Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import MaintenanceStatusControl from '@/app/components/MaintenanceStatusControl'
import { formatShortDate } from '@/lib/crm'
import { CUSTOMER_LOOKAHEAD_DAYS, customerLookaheadEnd, isMaintenanceSchemaMissing, MAINTENANCE_FREQUENCIES, MAINTENANCE_VISIT_COLUMNS, sameMaintenanceCycle, type MaintenanceVisit, type UpcomingMaintenanceVisit } from '@/lib/maintenanceVisits'
import { supabase } from '@/lib/supabaseClient'
import { warrantyToday } from '@/lib/warrantyImportHelpers'

const pageSize = 5

export default function UpcomingMaintenanceSection() {
  const [visits, setVisits] = useState<UpcomingMaintenanceVisit[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [schemaMissing, setSchemaMissing] = useState(false)

  useEffect(() => {
    const controller = new AbortController()

    async function loadVisits() {
      const start = warrantyToday()
      const first = page * pageSize
      try {
        const result = await supabase.from('maintenance_visits')
          .select(`${MAINTENANCE_VISIT_COLUMNS},companies!inner(company_name)`, { count: 'exact' })
          .gte('next_visit_date', start)
          .lte('next_visit_date', customerLookaheadEnd(start))
          .order('next_visit_date')
          .order('id')
          .range(first, first + pageSize - 1)
          .abortSignal(controller.signal)
          .overrideTypes<UpcomingMaintenanceVisit[], { merge: false }>()
        if (controller.signal.aborted) return
        if (result.error) {
          if (isMaintenanceSchemaMissing(result.error.code)) setSchemaMissing(true)
          else setLoadError(true)
        }
        else {
          setVisits(result.data)
          setCount(result.count ?? 0)
        }
      } catch {
        if (!controller.signal.aborted) setLoadError(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    void loadVisits()
    return () => controller.abort()
  }, [page])

  function changePage(nextPage: number) {
    setLoading(true)
    setLoadError(false)
    setPage(nextPage)
  }

  function saveStatus(saved: MaintenanceVisit) {
    setVisits((current) => current.map((visit) => sameMaintenanceCycle(visit, saved) ? { ...visit, planned: saved.planned } : visit))
  }

  if (schemaMissing) return null

  return (
    <section aria-labelledby="upcoming-maintenance-heading" className="rounded-2xl border border-stone-200 bg-white shadow-[0_12px_40px_rgba(16,19,18,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-5 py-5">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-50 text-red-600"><Wrench size={18} aria-hidden="true" /></span>
          <div>
            <h2 id="upcoming-maintenance-heading" className="text-lg font-black tracking-tight text-stone-950">Upcoming maintenance visits</h2>
            <p className="text-xs text-stone-600">Next {CUSTOMER_LOOKAHEAD_DAYS} days</p>
          </div>
        </div>
        <Link href="/customers" className="text-xs font-black text-red-600 hover:text-red-700">View customers</Link>
      </div>
      <div className="px-5" aria-busy={loading}>
        {loading ? <p className="py-5 text-sm text-stone-600">Loading maintenance visits…</p>
          : loadError ? <p role="alert" className="py-5 text-sm text-red-700">Maintenance visits could not be loaded.</p>
            : visits.length ? (
              <ul className="divide-y divide-stone-100">
                {visits.map((visit) => (
                  <li key={visit.id} className="flex items-start justify-between gap-3 py-4">
                    <div className="min-w-0 break-words">
                      <Link href={`/companies/${visit.company_id}#maintenance-visits`} className="text-sm font-black text-stone-900 hover:text-red-700">{visit.companies.company_name}</Link>
                      <p className="mt-1 text-xs font-bold text-stone-700">
                        <time dateTime={visit.next_visit_date}>{formatShortDate(visit.next_visit_date)}</time>
                        {visit.frequency ? ` · ${MAINTENANCE_FREQUENCIES[visit.frequency]}` : null}
                      </p>
                      {visit.details ? <p className="mt-1 text-xs text-stone-600">{visit.details}</p> : null}
                    </div>
                    <MaintenanceStatusControl visit={visit} onSaved={saveStatus} />
                  </li>
                ))}
              </ul>
            ) : <p className="py-5 text-sm text-stone-600">No upcoming maintenance visits.</p>}
      </div>
      {page > 0 || count > pageSize ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 px-5 py-3 text-xs font-semibold text-stone-600">
          {visits.length && !loading && !loadError ? <p>Showing {page * pageSize + 1}–{page * pageSize + visits.length} of {count}</p> : null}
          <div className="flex gap-3">
            <button type="button" disabled={loading || page === 0} onClick={() => changePage(page - 1)} className="text-red-700 hover:underline disabled:text-stone-400">Previous</button>
            <button type="button" disabled={loading || (page + 1) * pageSize >= count} onClick={() => changePage(page + 1)} className="text-red-700 hover:underline disabled:text-stone-400">Next</button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
