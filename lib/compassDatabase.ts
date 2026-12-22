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

async function signingKey() {
  const jwk: JWK = JSON.parse(process.env.COMPASS_DATABASE_SIGNING_JWK || '{}')
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y || !jwk.kid || (jwk.alg && jwk.alg !== 'ES256')) {
    throw Error('Invalid Compass database signing key')
  }
  // Supabase CLI exports both sign and verify. Web Crypto private keys
  // support signing only. Keep the imported material scoped to that use.
  if (jwk.key_ops && !jwk.key_ops.includes('sign')) throw Error('Key cannot sign')
  const key = await importJWK({ ...jwk, key_ops: ['sign'] }, 'ES256')
  return { key, kid: jwk.kid, x: jwk.x, y: jwk.y }
}

// During staged rollout the password form must remain usable if the key
// isn't trusted yet. The discovery request sends no user or key material.
export async function databaseKeyPublished() {
  try {
    const { kid, x, y } = await signingKey()
    const url = new URL('/auth/v1/.well-known/jwks.json', process.env.NEXT_PUBLIC_SUPABASE_URL!)
    if (url.protocol !== 'https:') return false
    const response = await fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(3000), next: { revalidate: 60 },
    })
    if (!response.ok) return false
    const { keys } = await response.json()
    return Array.isArray(keys) && keys.some((k: JWK) => k.kid === kid && k.kty === 'EC' && k.crv === 'P-256' &&
      k.x === x && k.y === y && (!k.alg || k.alg === 'ES256') && (!k.use || k.use === 'sig') &&
      (!k.key_ops || k.key_ops.includes('verify')))
  } catch {
    return false
  }
}

// Use a Supabase-imported signing key. The browser receives only a short-lived
// authenticated token, never the private key or a service-role credential.
export async function databaseToken(id: string, sessionExpiry: number, administrator: boolean) {
  const now = Math.floor(Date.now() / 1000)
  if (!uuid(id) || !(sessionExpiry > now)) throw Error('Invalid database identity')
  const { key, kid } = await signingKey()
  const expires = Math.min(sessionExpiry, now + 300)
  const token = await new SignJWT({ role: 'authenticated', compass_access: 'entra', compass_admin: administrator === true })
    .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid })
    .setSubject(id).setAudience('authenticated').setIssuer('compass')
    .setIssuedAt(now).setExpirationTime(expires).sign(key)
  return { token, expires }
}

export function createDatabaseClient(token: string) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    accessToken: async () => token,
  })
}
