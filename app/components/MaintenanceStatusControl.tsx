import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { formatShortDate } from '@/lib/crm'
import { isMaintenancePlanningColumnMissing, MAINTENANCE_BOOKING_UNAVAILABLE, maintenanceStatusLabel, type MaintenanceVisit } from '@/lib/maintenanceVisits'
import { supabase } from '@/lib/supabaseClient'
import { parseWarrantyDate } from '@/lib/warrantyImportHelpers'

export default function MaintenanceStatusControl({ visit, onSaved }: {
  visit: MaintenanceVisit
  onSaved: (visit: MaintenanceVisit) => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [choosingDate, setChoosingDate] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const dialogTitle = useId()
  const hasPlanningDates = visit.planned_for !== undefined

  useEffect(() => {
    const element = dialog.current
    if (!choosingDate || !element) return
    element.showModal()
    return () => element.close()
  }, [choosingDate])

  function chooseDate() {
    setError('')
    setChoosingDate(true)
  }

  function cancelDate() {
    if (saving) return
    setError('')
    setChoosingDate(false)
  }

  function saveDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const plannedFor = parseWarrantyDate(String(new FormData(event.currentTarget).get('planned_for') ?? ''))
    if (!plannedFor) {
      setError('Enter a valid planned visit date.')
      return
    }
    void stamp(plannedFor)
  }

  async function stamp(plannedFor: string | null) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const planned = plannedFor !== null
      const writeDate = planned || hasPlanningDates
      const update = supabase.from('maintenance_visits')
        .update(writeDate ? { planned, planned_for: plannedFor } : { planned })
        .eq('id', visit.id)
        .eq('next_visit_date', visit.next_visit_date)
        .eq('planned', visit.planned)
      const matchingCycle = visit.last_visit_date
        ? update.eq('last_visit_date', visit.last_visit_date)
        : update.is('last_visit_date', null)
      const matchingPlan = !writeDate ? matchingCycle : visit.planned_for
        ? matchingCycle.eq('planned_for', visit.planned_for)
        : matchingCycle.is('planned_for', null)
      const { data, error: updateError } = await matchingPlan.select(writeDate ? 'planned,planned_for' : 'planned')
        .maybeSingle<Pick<MaintenanceVisit, 'planned' | 'planned_for'>>()
      if (updateError) {
        setError(isMaintenancePlanningColumnMissing(updateError) ? MAINTENANCE_BOOKING_UNAVAILABLE : 'The visit status could not be saved.')
        return
      }
      if (!data) {
        setError('This visit changed. Refresh and try again.')
        return
      }
      setChoosingDate(false)
      onSaved({ ...visit, ...data })
    } catch {
      setError('The visit status could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5 text-right">
      <span role="status" className={`rounded-full px-2 py-1 text-xs font-bold ${visit.planned ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
        {maintenanceStatusLabel(visit.planned)}
      </span>
      {visit.planned_for ? <p className="text-xs font-semibold text-stone-700">Booked for <time dateTime={visit.planned_for}>{formatShortDate(visit.planned_for)}</time></p> : null}
      <button type="button" disabled={saving} onClick={chooseDate} className="text-xs font-bold text-red-700 hover:underline disabled:opacity-50">
        {visit.planned_for ? 'Change planned date' : visit.planned ? 'Set planned date' : 'Mark as planned'}
      </button>
      {visit.planned ? (
        <button type="button" disabled={saving} onClick={() => void stamp(null)} className="text-xs font-bold text-red-700 hover:underline disabled:opacity-50">
          {saving && !choosingDate ? 'Saving…' : 'Mark as unplanned'}
        </button>
      ) : null}
      {error && !choosingDate ? <p role="alert" className="max-w-40 text-xs text-red-700">{error}</p> : null}
      {choosingDate ? (
        <dialog ref={dialog} aria-labelledby={dialogTitle} onCancel={(event) => { event.preventDefault(); cancelDate() }}
          className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 text-left shadow-2xl backdrop:bg-stone-950/45 backdrop:backdrop-blur-sm">
          <form onSubmit={saveDate}>
            <h2 id={dialogTitle} className="text-xl font-black text-stone-950">Plan maintenance visit</h2>
            <p className="mt-2 text-sm text-stone-600">Due {formatShortDate(visit.next_visit_date)}</p>
            <label className="mt-4 block text-sm font-bold text-stone-700">
              Planned visit date
              <input type="date" name="planned_for" required defaultValue={visit.planned_for ?? ''} disabled={saving} className="form-input mt-2" />
            </label>
            {error ? <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{error}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={cancelDate} disabled={saving} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-bold text-stone-700 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save planned date'}</button>
            </div>
          </form>
        </dialog>
      ) : null}
    </div>
  )
}
