import 'server-only'

import type { User } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { getAuthConfig } from './authConfig'
import { canUseEmergencyLogin } from './authPolicy'
import { readWorkspaceSession, sessionCookie } from './entra'
import { localAccount } from './previewDatabase'
import { createDatabaseClient, databaseToken, mappedUser } from './compassDatabase'
import { isValidEmail } from './marketingImportHelpers'
import { createSupabaseServerClient } from './supabaseServer'

export async function getSettingsAccount() {
  const config = getAuthConfig()
  const direct = await readWorkspaceSession(config, (await cookies()).get(sessionCookie)?.value)
  if (direct?.local) {
    const account = await localAccount(config, direct.local.oid, direct.local.binding, direct)
    if (!account || account.user.id !== direct.id) return null
    return { ...account, supabase: createDatabaseClient(account.database.token), direct }
  }
  if (direct) {
    const user = await mappedUser(direct.id)
    if (!user) return null
    const database = await databaseToken(direct.id, direct.expires, direct.administrator)
    return { user, supabase: createDatabaseClient(database.token), direct, database }
  }
  const supabase = await createSupabaseServerClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || user.is_anonymous) return null

  if (config.ssoEnabled) {
    const { data: claims, error: claimsError } = await supabase.auth.getClaims()
    if (claimsError || claims?.claims.sub !== user.id || !canUseEmergencyLogin(claims.claims, config.masterUserId)) return null
  }
  return { user, supabase, direct: null, database: null }
}

export function verifiedDigestEmail(user: User) {
  const email = user.email?.trim().toLowerCase()
  const banned = user.banned_until && Date.parse(user.banned_until) > Date.now()
  return email && !banned && !user.is_anonymous && user.email_confirmed_at && isValidEmail(email) ? email : null
}

export function legacyDigestEmail() {
  const email = process.env.CUSTOMER_DIGEST_RECIPIENT?.trim().toLowerCase()
  return email && isValidEmail(email) ? email : null
}
