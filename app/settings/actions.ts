'use server'

import { loadDigestItems, sendClaimedDigest } from '@/lib/customerDigestServer'
import { getM365ConfigStatus } from '@/lib/m365Graph'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { isDigestPreference, isThemePreference, type ThemePreference } from '@/lib/userSettings'
import { getSettingsAccount, verifiedDigestEmail } from '@/lib/userSettingsServer'
import { warrantyToday } from '@/lib/warrantyImportHelpers'

type ActionResult = { message: string; ok?: boolean; theme?: ThemePreference }

export async function savePreferences(_: ActionResult, form: FormData): Promise<ActionResult> {
  const theme = form.get('theme')
  const cadence = form.get('digest_cadence')
  if (!isThemePreference(theme) || !isDigestPreference(cadence)) return { message: 'Choose a valid theme and digest frequency.' }

  const account = await getSettingsAccount()
  if (!account || account.user.id !== form.get('account_id')) return { message: 'Your session changed. Refresh Settings and try again.' }
  if (cadence !== 'off' && !verifiedDigestEmail(account.user)) return { message: 'Verify your account email to enable the digest.' }

  const client = createSupabaseAdminClient()
  if (!client) return { message: 'Settings are temporarily unavailable.' }
  const { error } = await client.from('compass_user_settings').upsert({ user_id: account.user.id, theme, digest_cadence: cadence })
  if (error) return { message: 'Your settings could not be saved.' }
  return { ok: true, message: 'Settings saved.', theme }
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
  const items = await loadDigestItems(client, today)
  if (!items) return { message: 'The digest data could not be loaded.' }

  const result = await sendClaimedDigest(client, {
    address, cadence, today, items, key: `test/${cadence}/${now.toISOString().slice(0, 16)}`, test: true,
  })
  if (result === 'accepted') return { ok: true, message: `Microsoft 365 accepted the ${cadence} test for ${address}.` }
  if (result === 'already_claimed') return { message: 'A test of this type was already requested this minute.' }
  return { message: 'Test delivery could not be confirmed. Check your inbox before trying again.' }
}
