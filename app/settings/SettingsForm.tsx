'use client'

import { useActionState, useEffect, useState } from 'react'
import { Mail, Monitor, Moon, Sun } from 'lucide-react'
import { useWorkspaceTheme } from '@/app/components/WorkspaceTheme'
import type { DigestPreference, ThemePreference } from '@/lib/userSettings'
import { savePreferences, sendDigestTest } from './actions'

const appearance = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const

const card = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6'
const secondaryButton = 'rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-50'

export default function SettingsForm({ accountId, theme, cadence, verifiedEmail, settingsReady, mailReady, scheduleReady }: {
  accountId: string
  theme: ThemePreference
  cadence: DigestPreference
  verifiedEmail: string | null
  settingsReady: boolean
  mailReady: boolean
  scheduleReady: boolean
}) {
  const [saved, save, saving] = useActionState(savePreferences, { message: '' })
  const [tested, test, sending] = useActionState(sendDigestTest, { message: '' })
  const [selectedTheme, setSelectedTheme] = useState(theme)
  const [selectedCadence, setSelectedCadence] = useState(verifiedEmail ? cadence : 'off')
  const updateTheme = useWorkspaceTheme()

  useEffect(() => {
    if (saved.theme) updateTheme(accountId, saved.theme)
  }, [accountId, saved.theme, updateTheme])

  return (
    <div className="mt-7 space-y-5">
      {!settingsReady ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">Account settings need database setup before they can be saved.</p> : null}

      <form action={save} className="space-y-5">
        <input type="hidden" name="account_id" value={accountId} />
        <fieldset disabled={saving || !settingsReady} className={card}>
          <legend className="sr-only">Appearance</legend>
          <h2 className="text-lg font-black text-stone-950">Appearance</h2>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
            {appearance.map(({ value, label, icon: Icon }) => (
              <label key={value} className="relative block cursor-pointer">
                <input className="peer sr-only" name="theme" type="radio" value={value} checked={selectedTheme === value} onChange={() => setSelectedTheme(value)} required />
                <span className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 px-2 py-3 text-sm font-bold text-stone-700 peer-checked:border-red-500 peer-checked:bg-red-50 peer-checked:text-red-700 peer-focus-visible:ring-2 peer-focus-visible:ring-red-500">
                  <Icon size={16} aria-hidden="true" /> {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset disabled={saving || !settingsReady} className={card}>
          <legend className="sr-only">Email digest</legend>
          <h2 className="flex items-center gap-2 text-lg font-black text-stone-950"><Mail size={19} aria-hidden="true" /> Email digest</h2>
          <p className="mt-2 text-sm text-stone-600">Get the next 30 days of warranty expiries and maintenance visits, with their current statuses.</p>
          <label className="mt-4 block text-sm font-bold text-stone-800">
            Frequency
            <select name="digest_cadence" value={selectedCadence} onChange={(event) => setSelectedCadence(event.currentTarget.value as DigestPreference)} className="form-input mt-1">
              <option value="off">Off</option>
              <option value="daily" disabled={!verifiedEmail}>Daily at 9 a.m. UK time</option>
              <option value="weekly" disabled={!verifiedEmail}>Mondays at 9 a.m. UK time</option>
            </select>
          </label>
          {!verifiedEmail ? <p className="mt-3 text-sm text-stone-600">Verify your account email to receive the digest.</p> : null}
          {settingsReady && !scheduleReady ? <p className="mt-3 text-sm text-amber-900">Scheduled delivery is awaiting server setup.</p> : null}
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {saved.message ? <p role={saved.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${saved.ok ? 'text-emerald-700' : 'text-red-700'}`}>{saved.message}</p> : null}
          <button disabled={saving || !settingsReady} className="ml-auto rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white hover:bg-red-700 disabled:opacity-50">{saving ? 'Saving…' : 'Save settings'}</button>
        </div>
      </form>

      <form action={test} className={card}>
        <input type="hidden" name="account_id" value={accountId} />
        <h2 className="text-lg font-black text-stone-950">Test a digest</h2>
        <p className="mt-2 break-words text-sm text-stone-600">
          {verifiedEmail ? <>Send a test using current Compass data to <span className="font-semibold">{verifiedEmail}</span>.</> : 'Verify your account email to send a test.'}
        </p>
        {settingsReady && !mailReady ? <p className="mt-3 text-sm text-amber-900">Test email is awaiting Microsoft 365 setup.</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button name="cadence" value="daily" disabled={sending || !mailReady || !verifiedEmail} className={secondaryButton}>Send daily test</button>
          <button name="cadence" value="weekly" disabled={sending || !mailReady || !verifiedEmail} className={secondaryButton}>Send weekly test</button>
        </div>
        {sending ? <p role="status" className="mt-3 text-sm text-stone-600">Sending test…</p> : null}
        {tested.message ? <p role={tested.ok ? 'status' : 'alert'} className={`mt-3 text-sm font-semibold ${tested.ok ? 'text-emerald-700' : 'text-red-700'}`}>{tested.message}</p> : null}
      </form>
    </div>
  )
}
