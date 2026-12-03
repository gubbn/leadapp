import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import AppHeader from '@/app/components/AppHeader'
import { getM365ConfigStatus } from '@/lib/m365Graph'
import { DIGEST_PREFERENCE_COLUMNS, isDigestTimesSchemaMissing, isThemePreference, readAccountTheme, readDigestTimes } from '@/lib/userSettings'
import { getSettingsAccount, legacyDigestEmail, verifiedDigestEmail } from '@/lib/userSettingsServer'
import SettingsForm from './SettingsForm'

export const metadata: Metadata = { title: 'Settings' }

export default async function SettingsPage() {
  const account = await getSettingsAccount()
  if (!account) redirect('/login?next=%2Fsettings')

  const { user, supabase } = account
  const settings = supabase.from('compass_user_settings')
  const withTimes = await settings.select(`theme,${DIGEST_PREFERENCE_COLUMNS}`).eq('user_id', user.id).maybeSingle()
  const { data, error } = isDigestTimesSchemaMissing(withTimes.error)
    ? await settings.select('theme,digest_cadence').eq('user_id', user.id).maybeSingle()
    : withTimes
  const verifiedEmail = verifiedDigestEmail(user)
  const theme = readAccountTheme(user.user_metadata) ?? (isThemePreference(data?.theme) ? data.theme : 'light')
  const times = readDigestTimes(data, verifiedEmail && verifiedEmail === legacyDigestEmail() ? 'weekly' : 'off')
  const hasServerKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())
  const settingsReady = !withTimes.error && hasServerKey
  const mailReady = !error && hasServerKey && getM365ConfigStatus().ready

  return (
    <>
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-4xl font-black tracking-tight text-stone-950">Settings</h1>
        <p className="mt-2 break-words text-sm text-stone-600">Signed in as <span className="font-semibold text-stone-800">{user.email ?? 'your Compass account'}</span></p>
        <SettingsForm
          key={user.id} accountId={user.id} theme={theme} times={times} verifiedEmail={verifiedEmail}
          settingsReady={settingsReady} mailReady={mailReady} scheduleReady={mailReady && Boolean(process.env.CRON_SECRET?.trim())}
        />
      </main>
    </>
  )
}
