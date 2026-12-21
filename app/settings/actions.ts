'use server'

import { DIGEST_DATA_MESSAGES, loadDigestItems, sendClaimedDigest } from '@/lib/customerDigestServer'
import { getM365ConfigStatus } from '@/lib/m365Graph'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { ACCOUNT_THEME_KEY, isDigestTime, isDigestTimesSchemaMissing, isThemePreference } from '@/lib/userSettings'
import { getSettingsAccount, verifiedDigestEmail } from '@/lib/userSettingsServer'
import { warrantyToday } from '@/lib/warrantyImportHelpers'
import { weeklyProductExpiries } from '@/lib/productExpiries'

type ActionResult = { message: string; ok?: boolean }

export async function saveAppearance(accountId: string, theme: unknown): Promise<ActionResult> {
  if (!isThemePreference(theme)) return { message: 'Choose a valid appearance.' }
  const account = await getSettingsAccount()
  if (!account || account.user.id !== accountId) return { message: 'Your session changed. Refresh Settings and try again.' }

  const admin = account.direct ? createSupabaseAdminClient() : null
  if (account.direct && !admin) return { message: 'Settings are temporarily unavailable.' }
  const { error } = admin
    ? await admin.auth.admin.updateUserById(account.user.id, { user_metadata: { [ACCOUNT_THEME_KEY]: theme } })
    : await account.supabase.auth.updateUser({ data: { [ACCOUNT_THEME_KEY]: theme } })
  if (error) return { message: 'Your appearance could not be saved.' }
  return { ok: true, message: 'Appearance saved.' }
}

export async function saveDigestPreferences(_: ActionResult, form: FormData): Promise<ActionResult> {
  const daily = form.has('daily_enabled') ? form.get('daily_time') : null
  const weekly = form.has('weekly_enabled') ? form.get('weekly_time') : null
  if ((form.has('daily_enabled') && !isDigestTime(daily)) || (form.has('weekly_enabled') && !isDigestTime(weekly))) {
    return { message: 'Enter a send time for each enabled digest.' }
  }

  const account = await getSettingsAccount()
  if (!account || account.user.id !== form.get('account_id')) return { message: 'Your session changed. Refresh Settings and try again.' }
  if ((daily || weekly) && !verifiedDigestEmail(account.user)) return { message: 'Verify your account email to enable the digest.' }

  const client = createSupabaseAdminClient()
  if (!client) return { message: 'Settings are temporarily unavailable.' }
  const { error } = await client.from('compass_user_settings').upsert({
    user_id: account.user.id,
    digest_cadence: weekly ? 'weekly' : daily ? 'daily' : 'off',
    daily_digest_time: daily,
    weekly_digest_time: weekly,
  }, { defaultToNull: false })
  if (isDigestTimesSchemaMissing(error)) return { message: 'Digest send times need the latest database update.' }
  if (error) return { message: 'Your settings could not be saved.' }
  return { ok: true, message: 'Digest settings saved.' }
}

export async function sendDigestTest(_: ActionResult, form: FormData): Promise<ActionResult> {
  const cadence = form.get('cadence')
  if (cadence !== 'daily' && cadence !== 'weekly') return { message: 'Choose a daily or weekly test.' }

  const account = await getSettingsAccount()
  if (!account || account.user.id !== form.get('account_id')) return { message: 'Your session changed. Refresh Settings and try again.' }
  const address = verifiedDigestEmail(account.user)
  if (!address) return { message: 'Verify your account email to send a test.' }

  const client = createSupabaseAdminClient()
  if (!client || !getM365ConfigStatus().ready) return { message: 'Digest email sending is unavailable. Check the Microsoft 365 and database setup.' }
  const now = new Date()
  const today = warrantyToday(now)
  const report = await loadDigestItems(client, today, [cadence])
  if (report.failure) return { message: DIGEST_DATA_MESSAGES[report.failure] }

  const result = await sendClaimedDigest(client, {
    address, cadence, today, items: report.items, key: `test/${cadence}/${now.toISOString().slice(0, 16)}`, test: true,
    adminExpiries: cadence === 'weekly' && account.direct?.administrator === true
      ? await weeklyProductExpiries(client, today, account.supabase) : undefined,
  })
  if (result === 'accepted') return { ok: true, message: `Microsoft 365 accepted the ${cadence} test for ${address}.` }
  if (result === 'already_claimed') return { message: 'A test of this type was already requested this minute.' }
  return { message: 'Test delivery could not be confirmed. Check your inbox before trying again.' }
}
