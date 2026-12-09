import Link from 'next/link'
import { Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import MaintenanceStatusControl from '@/app/components/MaintenanceStatusControl'
import { formatShortDate } from '@/lib/crm'
import { CUSTOMER_LOOKAHEAD_DAYS, customerLookaheadEnd, isMaintenancePlanningColumnMissing, isMaintenanceSchemaMissing, MAINTENANCE_FREQUENCIES, MAINTENANCE_VISIT_COLUMNS, MAINTENANCE_VISIT_PLANNING_COLUMNS, sameMaintenanceCycle, type MaintenanceVisit, type UpcomingMaintenanceVisit } from '@/lib/maintenanceVisits'
import { supabase } from '@/lib/supabaseClient'
import { warrantyToday } from '@/lib/warrantyImportHelpers'

const pageSize = 5

export default function UpcomingMaintenanceSection() {
  const [schemaMissing, setSchemaMissing] = useState(false)

  if (schemaMissing) return null

  return (
    <section aria-labelledby="upcoming-maintenance-heading" className="rounded-2xl border border-stone-200 bg-white shadow-[0_12px_40px_rgba(16,19,18,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-5 py-5">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-50 text-red-600"><Wrench size={18} aria-hidden="true" /></span>
          <h2 id="upcoming-maintenance-heading" className="text-lg font-black tracking-tight text-stone-950">Upcoming maintenance visits</h2>
        </div>
        <Link href="/customers" className="text-xs font-black text-red-600 hover:text-red-700">View customers</Link>
      </div>
      <MaintenanceVisitList overdue onSchemaMissing={setSchemaMissing} />
      <MaintenanceVisitList overdue={false} onSchemaMissing={setSchemaMissing} />
    </section>
  )
}

function MaintenanceVisitList({ overdue, onSchemaMissing }: {
  overdue: boolean
  onSchemaMissing: (missing: boolean) => void
}) {
  const [visits, setVisits] = useState<UpcomingMaintenanceVisit[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const headingId = overdue ? 'overdue-maintenance-visits' : 'due-maintenance-visits'

  useEffect(() => {
    const controller = new AbortController()

    async function loadVisits() {
      const start = warrantyToday()
      const first = page * pageSize
      try {
        const load = (columns: string) => {
          const query = supabase.from('maintenance_visits').select(`${columns},companies!inner(company_name)`, { count: 'exact' })
            .or('frequency.not.is.null,last_visit_date.is.null')
          const dateRange = overdue
            ? query.lt('next_visit_date', start)
            : query.gte('next_visit_date', start).lte('next_visit_date', customerLookaheadEnd(start))
          return dateRange.order('next_visit_date').order('id').range(first, first + pageSize - 1)
            .abortSignal(controller.signal).overrideTypes<UpcomingMaintenanceVisit[], { merge: false }>()
        }
        const withDates = await load(MAINTENANCE_VISIT_PLANNING_COLUMNS)
        const result = isMaintenancePlanningColumnMissing(withDates.error) && !controller.signal.aborted
          ? await load(MAINTENANCE_VISIT_COLUMNS)
          : withDates
        if (controller.signal.aborted) return
        if (result.error) {
          if (isMaintenanceSchemaMissing(result.error.code)) onSchemaMissing(true)
          else setLoadError(true)
        } else {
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
  }, [overdue, page, onSchemaMissing])

  function changePage(nextPage: number) {
    setLoading(true)
    setLoadError(false)
    setPage(nextPage)
  }

  function saveStatus(saved: MaintenanceVisit) {
    setVisits((current) => current.map((visit) => sameMaintenanceCycle(visit, saved)
      ? { ...visit, planned: saved.planned, planned_for: saved.planned_for }
      : visit))
  }

  return (
    <section aria-labelledby={headingId} className="border-b border-stone-100 px-5 py-4 last:border-b-0">
      <h3 id={headingId} className={`text-sm font-black ${overdue ? 'text-amber-800' : 'text-stone-900'}`}>
        {overdue ? 'Overdue' : `Next ${CUSTOMER_LOOKAHEAD_DAYS} days`}
      </h3>
      <div aria-busy={loading}>
        {loading ? <p className="mt-2 text-sm text-stone-600">Loading maintenance visits…</p>
          : loadError ? <p role="alert" className="mt-2 text-sm text-red-700">Maintenance visits could not be loaded.</p>
            : visits.length ? (
              <ul className="mt-1 divide-y divide-stone-100">
                {visits.map((visit) => (
                  <li key={visit.id} className="flex items-start justify-between gap-3 py-3 last:pb-0">
                    <div className="min-w-0 break-words">
                      <Link href={`/companies/${visit.company_id}#maintenance-visits`} className="text-sm font-black text-stone-900 hover:text-red-700">{visit.companies.company_name}</Link>
                      <p className={`mt-1 text-xs font-bold ${overdue ? 'text-amber-800' : 'text-stone-700'}`}>
                        {visit.planned_for ? 'Due ' : null}
                        <time dateTime={visit.next_visit_date}>{formatShortDate(visit.next_visit_date)}</time>
                        {visit.frequency ? ` · ${MAINTENANCE_FREQUENCIES[visit.frequency]}` : null}
                      </p>
                      {visit.details ? <p className="mt-1 text-xs text-stone-600">{visit.details}</p> : null}
                    </div>
                    <MaintenanceStatusControl visit={visit} onSaved={saveStatus} />
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-stone-600">{overdue ? 'No overdue maintenance visits.' : 'No upcoming maintenance visits.'}</p>}
      </div>
      {page > 0 || count > pageSize ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3 text-xs font-semibold text-stone-600">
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
