'use server'

import { getSettingsAccount } from '@/lib/userSettingsServer'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { warrantyToday } from '@/lib/warrantyImportHelpers'
import { weeklyInternalExpiries, weeklyProductExpiries } from '@/lib/productExpiries'

export async function todayProductExpiries() {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) return null
  const admin = createSupabaseAdminClient()
  const today = warrantyToday()
  const [rows, internal] = await Promise.all([
    admin ? weeklyProductExpiries(admin, today, account.supabase) : null,
    weeklyInternalExpiries(account.supabase, today),
  ])
  return { rows, internal }
}
