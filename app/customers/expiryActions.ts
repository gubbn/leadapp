'use server'

import { getSettingsAccount } from '@/lib/userSettingsServer'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { warrantyToday } from '@/lib/warrantyImportHelpers'
import { weeklyProductExpiries } from '@/lib/productExpiries'

export async function todayProductExpiries() {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const admin = createSupabaseAdminClient()
  return { rows: admin ? await weeklyProductExpiries(admin, warrantyToday(), account.supabase) : null }
}
