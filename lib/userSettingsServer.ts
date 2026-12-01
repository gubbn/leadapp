import 'server-only'

import type { User } from '@supabase/supabase-js'
import { getAuthConfig } from './authConfig'
import { canAccessWorkspace } from './authPolicy'
import { isValidEmail } from './marketingImportHelpers'
import { createSupabaseServerClient } from './supabaseServer'

export async function getSettingsAccount() {
  const supabase = await createSupabaseServerClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || user.is_anonymous) return null

  const config = getAuthConfig()
  if (config.ssoEnabled) {
    const { data: claims, error: claimsError } = await supabase.auth.getClaims()
    if (claimsError || claims?.claims.sub !== user.id || !canAccessWorkspace(claims.claims, config.masterUserId)) return null
  }
  return { user, supabase }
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
