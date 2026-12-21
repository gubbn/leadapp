'use client'

import { useState } from 'react'
import { MailMinus } from 'lucide-react'

export const campaignFooter = 'To stop receiving marketing emails from Fixing IT, reply to this email with UNSUBSCRIBE.'

export default function MarketingPreference({ email, optedOut, save }: {
  email: string; optedOut: boolean; save: () => Promise<string>
}) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (optedOut) return <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700">
    <MailMinus size={15} /> Marketing opted out
  </span>
  if (!email) return null
  if (!confirm) return <button type="button" onClick={() => { setError(''); setConfirm(true) }}
    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-800 hover:border-red-500 hover:text-red-700">
    <MailMinus size={15} /> Unsubscribe from marketing
  </button>

  async function commit() {
    setBusy(true)
    try {
      const message = await save()
      if (!message) setConfirm(false)
      setError(message)
    } catch { setError('Could not confirm this change. Refresh and check the contact.') }
    finally { setBusy(false) }
  }
  return <div className="max-w-sm rounded-xl border border-red-200 bg-white p-3 text-left text-xs text-stone-700">
    <p className="break-all font-bold">Stop marketing to {email}?</p>
    <p className="mt-1">Other contacts at this company will keep their preferences. Service emails are unaffected.</p>
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-3 font-bold">
      <button disabled={busy} type="button" onClick={() => setConfirm(false)}>Cancel</button>
      <button disabled={busy} type="button" onClick={commit} className="rounded-lg bg-red-600 px-3 py-2 text-white">
        {busy ? 'Saving…' : 'Confirm unsubscribe'}
      </button>
    </div>
  </div>
}
