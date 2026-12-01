import { useState } from 'react'
import { maintenanceStatusLabel, type MaintenanceVisit } from '@/lib/maintenanceVisits'
import { supabase } from '@/lib/supabaseClient'

export default function MaintenanceStatusControl({ visit, onSaved }: {
  visit: MaintenanceVisit
  onSaved: (visit: MaintenanceVisit) => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function stamp() {
    setSaving(true)
    setError('')
    try {
      const update = supabase.from('maintenance_visits')
        .update({ planned: !visit.planned })
        .eq('id', visit.id)
        .eq('next_visit_date', visit.next_visit_date)
      const matchingCycle = visit.last_visit_date
        ? update.eq('last_visit_date', visit.last_visit_date)
        : update.is('last_visit_date', null)
      const { data, error: updateError } = await matchingCycle.select('planned').maybeSingle()
      if (updateError) {
        setError('The visit status could not be saved.')
        return
      }
      if (!data) {
        setError('This visit changed. Refresh and try again.')
        return
      }
      onSaved({ ...visit, planned: data.planned })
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
      <button type="button" disabled={saving} onClick={stamp} className="text-xs font-bold text-red-700 hover:underline disabled:opacity-50">
        {saving ? 'Saving…' : visit.planned ? 'Mark as unplanned' : 'Mark as planned'}
      </button>
      {error ? <p role="alert" className="max-w-40 text-xs text-red-700">{error}</p> : null}
    </div>
  )
}
