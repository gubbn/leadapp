import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { formatShortDate } from '@/lib/crm'
import { supabase } from '@/lib/supabaseClient'
import { warrantyToday as londonDate } from '@/lib/warrantyImportHelpers'

type Receipt = {
  logged: boolean
  contact_date: string
  company_date: string
  ben_date: string | null
  maya_date: string | null
}

export function TeamDates({ ben, maya }: { ben?: string | null; maya?: string | null }) {
  if (!ben && !maya) return null
  return (
    <span className="mt-1 block text-xs font-medium leading-5 text-stone-600">
      {ben && <span className="block">Ben · {formatShortDate(ben)}</span>}
      {maya && <span className="block">Maya · {formatShortDate(maya)}</span>}
    </span>
  )
}

type Props = {
  companyId: string
  contactId: string
  name: string
  disabled?: boolean
  onSaved: (receipt: Receipt) => void
}

export default function TeamContact({ companyId, contactId, name, disabled, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const today = open ? londonDate() : ''
  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const date = String(form.get('date'))
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.rpc('record_team_contact', {
        p_company_id: companyId,
        p_contact_id: contactId,
        p_agent: form.get('agent'),
        p_event: form.get('event'),
        // UTC midnight is always on the selected UK date. For today, use
        // the current instant to also cover the first hour of a BST day.
        p_occurred_at: date === londonDate() ? new Date().toISOString() : date + 'T00:00:00Z',
      })
      if (error || !data?.contact_date) {
        setError(error?.code === 'PGRST202' ? 'Contact sync has not been installed yet.' :
          'Could not sync both records. Check the date and company link, then try again.')
        return
      }
      dialog.current?.close()
      onSaved(data as Receipt)
    } catch {
      setError('Could not confirm the update. Retry with the same details to check both records.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" disabled={disabled || busy} onClick={() => {
        setError('')
        setOpen(true)
      }} className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-black text-stone-700 hover:bg-stone-50 disabled:opacity-50">
        Log Ben or Maya contact
      </button>
      {open && <dialog ref={dialog} aria-labelledby={heading} onClose={() => setOpen(false)} onCancel={event => { if (busy) event.preventDefault() }}
        className="m-auto w-[min(28rem,94vw)] rounded-2xl bg-white p-6 text-left text-stone-950 shadow-xl backdrop:bg-black/40">
        <h2 id={heading} className="text-xl font-black">Log contact with {name}</h2>
        <p className="mt-2 text-sm leading-6 text-stone-600">Record a completed interaction. This updates the person and company together, keeps newer dates and sends no messages.</p>
        <form className="mt-5 space-y-4 text-sm font-bold" onSubmit={save}>
          <label className="block">Contact made by
            <select name="agent" required defaultValue="" className="form-input mt-1">
              <option disabled value="">Select a person</option><option>Ben</option><option>Maya</option>
            </select>
          </label>
          <label className="block">Confirmed activity
            <select name="event" required defaultValue="" className="form-input mt-1">
              <option disabled value="">Select activity</option>
              <option value="email_sent">Email sent</option>
              <option value="call_completed">Call completed</option>
              <option value="meeting_held">Meeting held</option>
            </select>
          </label>
          <label className="block">Contact date (UK)
            <input name="date" type="date" required defaultValue={today} max={today} className="form-input mt-1" />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" disabled={busy} className="rounded-xl bg-red-600 px-4 py-2 text-white">{busy ? 'Saving…' : 'Save to both records'}</button>
          </div>
        </form>
      </dialog>}
    </>
  )
}
