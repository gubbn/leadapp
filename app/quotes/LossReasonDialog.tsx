'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'

export default function LossReasonDialog({ number, editing, cancel, confirm }: {
  number: string; editing?: boolean; cancel: () => void; confirm: (reason: string) => Promise<void> | void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const reason = String(new FormData(event.currentTarget).get('reason') || '').trim()
    setSaving(true)
    setError('')
    try {
      await confirm(reason)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="loss-title" onCancel={e => { e.preventDefault(); if (!saving) cancel() }}
    className="m-auto w-[min(28rem,92vw)] rounded-2xl bg-white p-6 text-stone-900 shadow-xl backdrop:bg-black/40">
    <form onSubmit={submit} className="grid gap-4">
      <h2 id="loss-title" className="wrap-anywhere text-xl font-black">Mark {number} as lost?</h2>
      <label className="grid gap-2 text-sm font-bold">Reason for loss (optional)
        <textarea className="form-input resize-y" name="reason" rows={4} disabled={saving} placeholder="Why did the customer decline?" />
      </label>
      <p className="text-sm leading-5 text-stone-600">The reason will be added to the quote notes.
        {editing && ' Choose Save quote afterwards to save your changes.'}</p>
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      <div className="flex justify-end gap-3 text-sm font-bold">
        <button type="button" disabled={saving} className="px-3" onClick={cancel}>Cancel</button>
        <button disabled={saving} className="rounded-xl bg-red-600 px-4 py-2.5 text-white disabled:opacity-50">
          {saving ? 'Saving…' : editing ? 'Apply to quote' : 'Mark as lost'}
        </button>
      </div>
    </form>
  </dialog>
}
