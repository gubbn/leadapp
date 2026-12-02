import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import AppHeader from '@/app/components/AppHeader'
import { getM365ConfigStatus } from '@/lib/m365Graph'
import { isDigestPreference, isThemePreference, readAccountTheme } from '@/lib/userSettings'
import { getSettingsAccount, legacyDigestEmail, verifiedDigestEmail } from '@/lib/userSettingsServer'
import SettingsForm from './SettingsForm'

export const metadata: Metadata = { title: 'Settings' }

export default async function SettingsPage() {
  const account = await getSettingsAccount()
  if (!account) redirect('/login?next=%2Fsettings')

  const { user, supabase } = account
  const { data, error } = await supabase.from('compass_user_settings').select('theme,digest_cadence').eq('user_id', user.id).maybeSingle()
  const verifiedEmail = verifiedDigestEmail(user)
  const theme = readAccountTheme(user.user_metadata) ?? (isThemePreference(data?.theme) ? data.theme : 'light')
  const cadence = isDigestPreference(data?.digest_cadence) ? data.digest_cadence : verifiedEmail && verifiedEmail === legacyDigestEmail() ? 'weekly' : 'off'
  const settingsReady = !error && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())
  const mailReady = settingsReady && getM365ConfigStatus().ready

  return (
    <>
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-4xl font-black tracking-tight text-stone-950">Settings</h1>
        <p className="mt-2 break-words text-sm text-stone-600">Signed in as <span className="font-semibold text-stone-800">{user.email ?? 'your Compass account'}</span></p>
        <SettingsForm
          key={user.id} accountId={user.id} theme={theme} cadence={cadence} verifiedEmail={verifiedEmail}
          settingsReady={settingsReady} mailReady={mailReady} scheduleReady={mailReady && Boolean(process.env.CRON_SECRET?.trim())}
        />
      </main>
    </>
  )
}
