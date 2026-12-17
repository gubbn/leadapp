import 'server-only'

import { createClient } from '@supabase/supabase-js'
import { importJWK, SignJWT, type JWK } from 'jose'
import { uuid } from './authPolicy'
import { createSupabaseAdminClient } from './supabaseAdmin'

// The mapping preserves auth.users foreign keys, quote ownership and verified
// digest addresses. The admin client is never used for staff database queries.
export async function mappedUser(id: string) {
  const admin = createSupabaseAdminClient()
  if (!admin || !uuid(id)) return null
  const { data: { user }, error } = await admin.auth.admin.getUserById(id)
  if (error || !user || user.id !== id || user.is_anonymous || user.role !== 'authenticated' ||
      (user.banned_until && Date.parse(user.banned_until) > Date.now())) return null
  return user
}

// Use a Supabase-imported signing key. The browser receives only a short-lived
// authenticated token, never the private key or a service-role credential.
export async function databaseToken(id: string, sessionExpiry: number) {
  const now = Math.floor(Date.now() / 1000)
  if (!uuid(id) || !(sessionExpiry > now)) throw Error('Invalid database identity')
  const jwk: JWK = JSON.parse(process.env.COMPASS_DATABASE_SIGNING_JWK || '{}')
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.kid || (jwk.alg && jwk.alg !== 'ES256')) {
    throw Error('Invalid Compass database signing key')
  }
  // Supabase CLI exports both sign and verify. Web Crypto private keys
  // support signing only. Keep the imported material scoped to that use.
  if (jwk.key_ops && !jwk.key_ops.includes('sign')) throw Error('Key cannot sign')
  const key = await importJWK({ ...jwk, key_ops: ['sign'] }, 'ES256')
  const expires = Math.min(sessionExpiry, now + 300)
  const token = await new SignJWT({ role: 'authenticated', compass_access: 'entra' })
    .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: jwk.kid })
    .setSubject(id).setAudience('authenticated').setIssuer('compass')
    .setIssuedAt(now).setExpirationTime(expires).sign(key)
  return { token, expires }
}

export function createDatabaseClient(token: string) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    accessToken: async () => token,
  })
}
