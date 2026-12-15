import { useEffect, useState, type FormEvent } from 'react'
import MaintenanceStatusControl from '@/app/components/MaintenanceStatusControl'
import { formatShortDate } from '@/lib/crm'
import { isMaintenancePlanningColumnMissing, isMaintenanceSchemaMissing, MAINTENANCE_BOOKING_UNAVAILABLE, MAINTENANCE_FREQUENCIES, MAINTENANCE_VISIT_COLUMNS, MAINTENANCE_VISIT_PLANNING_COLUMNS, sameMaintenanceCycle, type MaintenanceFrequency, type MaintenanceVisit } from '@/lib/maintenanceVisits'
import { supabase } from '@/lib/supabaseClient'
import { parseWarrantyDate, warrantyToday } from '@/lib/warrantyImportHelpers'

const secondaryButton = 'rounded-lg border border-stone-200 px-3 py-2 text-xs font-black text-stone-700 hover:bg-stone-50 disabled:opacity-50'
const primaryButton = 'rounded-lg bg-red-600 px-3 py-2 text-xs font-black text-white hover:bg-red-700 disabled:opacity-50'
const visitAction = 'text-xs font-bold text-stone-600 hover:underline disabled:opacity-50'

type VisitEditor = { mode: 'new' } | { mode: 'edit' | 'record'; visit: MaintenanceVisit }
type CompletedVisit = {
  id: string
  completed_on: string
  frequency: MaintenanceFrequency | null
  details: string | null
}

export default function CompanyMaintenanceVisits({ companyId, canAddVisits, warrantyRevision }: {
  companyId: string
  canAddVisits: boolean
  warrantyRevision: number
}) {
  const [visits, setVisits] = useState<MaintenanceVisit[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [schemaMissing, setSchemaMissing] = useState(false)
  const [planningDatesAvailable, setPlanningDatesAvailable] = useState(false)
  const [planningNewVisit, setPlanningNewVisit] = useState(false)
  const [editor, setEditor] = useState<VisitEditor | null>(null)
  const [frequency, setFrequency] = useState<MaintenanceFrequency | ''>('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [history, setHistory] = useState<CompletedVisit[] | null>(null)
  const [historyError, setHistoryError] = useState('')
  const [historyRevision, setHistoryRevision] = useState(0)
  const today = warrantyToday()
  const showSection = !schemaMissing && (canAddVisits || visits.length > 0 || Boolean(history?.length))
  const editingVisit = editor && 'visit' in editor ? editor.visit : null
  const recording = editor?.mode === 'record'
  const firstDueDate = Boolean(frequency && editingVisit?.frequency && !editingVisit.last_visit_date)
  const enteringCompletedDate = recording || Boolean(frequency && !firstDueDate)

  useEffect(() => {
    const controller = new AbortController()

    async function loadVisits() {
      try {
        const load = (columns: string) => supabase.from('maintenance_visits')
          .select(columns)
          .eq('company_id', companyId)
          .order('next_visit_date')
          .order('id')
          .abortSignal(controller.signal)
          .overrideTypes<MaintenanceVisit[], { merge: false }>()
        const withDates = await load(MAINTENANCE_VISIT_PLANNING_COLUMNS)
        const { data, error } = isMaintenancePlanningColumnMissing(withDates.error) && !controller.signal.aborted
          ? await load(MAINTENANCE_VISIT_COLUMNS)
          : withDates
        if (controller.signal.aborted) return
        if (error) {
          if (isMaintenanceSchemaMissing(error.code)) setSchemaMissing(true)
          else setLoadError(true)
        } else {
          setSchemaMissing(false)
          setLoadError(false)
          setPlanningDatesAvailable(!withDates.error)
          setVisits(data ?? [])
        }
      } catch {
        if (!controller.signal.aborted) setLoadError(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    void loadVisits()
    return () => controller.abort()
  }, [companyId, warrantyRevision])

  useEffect(() => {
    const controller = new AbortController()

    async function loadHistory() {
      const rows: CompletedVisit[] = []
      const pageSize = 500
      try {
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from('maintenance_visit_history')
            .select('id,completed_on,frequency,details')
            .eq('company_id', companyId)
            .order('completed_on', { ascending: false }).order('id')
            .range(offset, offset + pageSize - 1)
            .abortSignal(controller.signal)
            .overrideTypes<CompletedVisit[], { merge: false }>()
          if (controller.signal.aborted) return
          if (error) {
            setHistoryError(isMaintenanceSchemaMissing(error.code)
              ? 'Visit history will be available after the maintenance database update.'
              : 'Visit history could not be loaded.')
            return
          }
          rows.push(...data)
          if (data.length < pageSize) break
        }
        setHistory(rows)
        setHistoryError('')
      } catch {
        if (!controller.signal.aborted) setHistoryError('Visit history could not be loaded.')
      }
    }

    void loadHistory()
    return () => controller.abort()
  }, [companyId, historyRevision])

  useEffect(() => {
    if (showSection && window.location.hash === '#maintenance-visits') {
      document.getElementById('maintenance-visits')?.scrollIntoView()
    }
  }, [showSection])

  useEffect(() => {
    if (editor) document.getElementById('maintenance-visit-date')?.focus()
  }, [editor])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || saving) return
    setSaveError('')
    const form = new FormData(event.currentTarget)
    const visitDate = parseWarrantyDate(String(form.get('date') ?? ''))
    if (!visitDate) {
      setSaveError('Enter a valid visit date.')
      return
    }
    if (enteringCompletedDate && visitDate > today) {
      setSaveError('A completed visit date must be today or earlier.')
      return
    }
    if (recording && editingVisit?.last_visit_date && visitDate <= editingVisit.last_visit_date) {
      setSaveError('Enter a date after the last recorded visit.')
      return
    }
    const planned = editor.mode === 'new' && form.has('planned')
    const plannedFor = planned ? parseWarrantyDate(String(form.get('planned_for') ?? '')) : null
    if (planned && !plannedFor) {
      setSaveError('Enter a valid planned visit date.')
      return
    }

    setSaving(true)
    try {
      const values = recording ? { last_visit_date: visitDate } : {
        frequency: frequency || null,
        visit_date: enteringCompletedDate ? null : visitDate,
        last_visit_date: enteringCompletedDate ? visitDate : null,
        details: String(form.get('details') ?? '').trim() || null,
      }
      const table = supabase.from('maintenance_visits')
      let query
      if (editingVisit) {
        const update = table.update(values).eq('id', editingVisit.id).eq('company_id', companyId)
          .eq('next_visit_date', editingVisit.next_visit_date)
        query = editingVisit.last_visit_date
          ? update.eq('last_visit_date', editingVisit.last_visit_date)
          : update.is('last_visit_date', null)
      } else {
        query = table.insert({ ...values, company_id: companyId, planned, ...(planned ? { planned_for: plannedFor } : {}) })
      }
      const columns = planningDatesAvailable || planned ? MAINTENANCE_VISIT_PLANNING_COLUMNS : MAINTENANCE_VISIT_COLUMNS
      const { data: saved, error } = await query.select(columns).maybeSingle<MaintenanceVisit>()
      if (error) {
        setSaveError(isMaintenancePlanningColumnMissing(error) ? MAINTENANCE_BOOKING_UNAVAILABLE : 'The maintenance visit could not be saved.')
        return
      }
      if (!saved) {
        setSaveError('This visit changed. Refresh the company record and try again.')
        return
      }
      setVisits((current) => {
        const updated = editingVisit ? current.map((visit) => {
          if (visit.id !== saved.id) return visit
          return sameMaintenanceCycle(visit, saved) ? { ...saved, planned: visit.planned, planned_for: visit.planned_for } : saved
        }) : [...current, saved]
        return updated.sort((a, b) => a.next_visit_date.localeCompare(b.next_visit_date) || a.id.localeCompare(b.id))
      })
      if (enteringCompletedDate) setHistoryRevision((current) => current + 1)
      setEditor(null)
    } catch {
      setSaveError('The maintenance visit could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  function openEditor(next: VisitEditor | null) {
    setSaveError('')
    setFrequency(next && 'visit' in next ? next.visit.frequency ?? '' : '')
    setPlanningNewVisit(false)
    setEditor(next)
  }

  function saveStatus(saved: MaintenanceVisit) {
    setVisits((current) => current.map((visit) => sameMaintenanceCycle(visit, saved)
      ? { ...visit, planned: saved.planned, planned_for: saved.planned_for }
      : visit))
  }

  if (!showSection) return null
  const active = visits.filter((visit) => visit.frequency || (!visit.last_visit_date && visit.next_visit_date >= today))
  const past = visits.filter((visit) => !visit.frequency && !visit.last_visit_date && visit.next_visit_date < today)
  const previous = [
    ...(history ?? []).map((visit) => ({ ...visit, date: visit.completed_on, unconfirmedVisit: null })),
    ...past.map((visit) => ({ ...visit, date: visit.next_visit_date, unconfirmedVisit: visit })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))

  function visitList(entries: MaintenanceVisit[]) {
    return (
      <ul className="mt-3 divide-y divide-stone-100">
        {entries.map((visit) => (
          <li key={visit.id} className="flex justify-between gap-4 py-3">
            <div className="min-w-0 break-words">
              {visit.frequency ? <p className="mb-1 text-xs font-bold text-stone-600">{MAINTENANCE_FREQUENCIES[visit.frequency]}</p> : null}
              <p className={`text-sm font-black ${visit.frequency && visit.next_visit_date < today ? 'text-amber-800' : 'text-stone-900'}`}>
                {visit.frequency ? (visit.next_visit_date < today ? 'Overdue · ' : 'Next due · ') : null}
                <time dateTime={visit.next_visit_date}>{formatShortDate(visit.next_visit_date)}</time>
              </p>
              {visit.last_visit_date ? <p className="mt-1 text-xs text-stone-600">Last visit · <time dateTime={visit.last_visit_date}>{formatShortDate(visit.last_visit_date)}</time></p> : null}
              {visit.details ? <p className="mt-1 text-sm text-stone-600">{visit.details}</p> : null}
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {(visit.frequency || history) ? <button type="button" onClick={() => openEditor({ mode: 'record', visit })} disabled={Boolean(editor)} className={visitAction}>Record visit</button> : null}
                <button type="button" onClick={() => openEditor({ mode: 'edit', visit })} disabled={Boolean(editor)} className={visitAction}>Edit visit</button>
              </div>
            </div>
            <MaintenanceStatusControl visit={visit} onSaved={saveStatus} />
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section id="maintenance-visits" aria-labelledby="maintenance-visits-title" className="mt-6 scroll-mt-28 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 id="maintenance-visits-title" className="text-xl font-black text-stone-950">Maintenance visits</h2>
        {canAddVisits && !loading && !loadError && !editor ? (
          <button type="button" onClick={() => openEditor({ mode: 'new' })} className={primaryButton}>Add visit</button>
        ) : null}
      </div>
      {editor ? (
        <form onSubmit={save} className="mt-4 rounded-xl bg-stone-50 p-4">
          <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">{recording ? 'Record completed visit' : editor.mode === 'new' ? 'Add maintenance visit' : 'Edit maintenance visit'}</legend>
            {!recording ? (
              <label className="text-sm font-bold text-stone-700">
                Visit frequency
                <select value={frequency} onChange={(event) => setFrequency(event.currentTarget.value as MaintenanceFrequency | '')} className="form-input mt-1">
                  <option value="">One-off</option>
                  {Object.entries(MAINTENANCE_FREQUENCIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            ) : null}
            <label className="text-sm font-bold text-stone-700">
              {recording ? 'Completed visit date' : firstDueDate ? 'First visit due' : frequency ? 'Last completed visit date' : 'Visit date'}
              <input
                key={enteringCompletedDate ? 'completed' : 'scheduled'}
                id="maintenance-visit-date" required type="date" name="date"
                max={enteringCompletedDate ? today : undefined}
                defaultValue={recording ? today : enteringCompletedDate ? editingVisit?.last_visit_date ?? '' : editingVisit?.next_visit_date ?? ''}
                className="form-input mt-1"
              />
            </label>
            {!recording ? (
              <label className="text-sm font-bold text-stone-700 sm:col-span-2">
                Details (optional)
                <input name="details" maxLength={240} defaultValue={editingVisit?.details ?? ''} className="form-input mt-1" />
              </label>
            ) : null}
            {editor.mode === 'new' ? (
              <label className="flex items-center gap-2 text-sm font-bold text-stone-700 sm:col-span-2">
                <input type="checkbox" name="planned" checked={planningNewVisit} onChange={(event) => setPlanningNewVisit(event.currentTarget.checked)} className="accent-red-600" /> {frequency ? 'Next visit is planned' : 'Visit is planned'}
              </label>
            ) : null}
            {editor.mode === 'new' && planningNewVisit ? (
              <label className="text-sm font-bold text-stone-700">
                Planned visit date
                <input type="date" name="planned_for" required className="form-input mt-1" />
              </label>
            ) : null}
          </fieldset>
          {saveError ? <p role="alert" className="mt-3 text-sm text-red-700">{saveError}</p> : null}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => openEditor(null)} className={secondaryButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : recording ? 'Record visit' : 'Save visit'}</button>
          </div>
        </form>
      ) : null}
      {loading ? <p className="mt-4 text-sm text-stone-600">Loading maintenance visits…</p>
        : loadError ? <p role="alert" className="mt-4 text-sm text-red-700">Maintenance visits could not be loaded.</p>
          : active.length ? visitList(active)
            : <p className="mt-4 text-sm text-stone-600">No upcoming maintenance visits.</p>}
      <section aria-labelledby="previous-maintenance-visits-title" className="mt-5 border-t border-stone-100 pt-4">
        <h3 id="previous-maintenance-visits-title" className="text-sm font-black text-stone-900">Previous visits</h3>
        {historyError ? <p role="status" className="mt-2 text-sm text-stone-600">{historyError}</p> : null}
        {previous.length ? (
          <div className="mt-3 overflow-x-auto">
            <table aria-labelledby="previous-maintenance-visits-title" className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 text-xs font-black text-stone-700">
                <tr>
                  <th scope="col" className="whitespace-nowrap py-2 pr-4">Visit date</th>
                  <th scope="col" className="py-2 pr-4">Frequency</th>
                  <th scope="col" className="py-2 pr-4">Details</th>
                  <th scope="col" className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-700">
                {previous.map(({ id, date, frequency, details, unconfirmedVisit }) => (
                  <tr key={id}>
                    <td className="whitespace-nowrap py-2 pr-4 font-bold"><time dateTime={date}>{formatShortDate(date)}</time></td>
                    <td className="whitespace-nowrap py-2 pr-4">{frequency ? MAINTENANCE_FREQUENCIES[frequency] : 'One-off'}</td>
                    <td className="break-words py-2 pr-4">{details || '—'}</td>
                    <td className="py-2">
                      {unconfirmedVisit ? (
                        <>
                          <p>Completion unrecorded</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {history ? <button type="button" onClick={() => openEditor({ mode: 'record', visit: unconfirmedVisit })} disabled={Boolean(editor)} className={visitAction}>Record visit</button> : null}
                            <button type="button" onClick={() => openEditor({ mode: 'edit', visit: unconfirmedVisit })} disabled={Boolean(editor)} className={visitAction}>Edit visit</button>
                          </div>
                        </>
                      ) : 'Completed'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : historyError ? null : (
          <p className="mt-2 text-sm text-stone-600">{history ? 'No previous visits recorded.' : 'Loading visit history…'}</p>
        )}
      </section>
    </section>
  )
}
