import { randomBytes, subtle } from 'node:crypto'
import { importJWK } from 'jose'
import { createClient } from '@supabase/supabase-js'

// Check the actual deployment's secrets in place. No staff token or account
// is needed, and errors must never print the key material or a response body.
async function checkProduction(env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) throw Error()
  const options = { redirect: 'error', signal: AbortSignal.timeout(15000) }
  const settings = await fetch(url + '/auth/v1/settings', {
    ...options, headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() },
  })
  if (!settings.ok) throw Error()
  console.log('Verified the Supabase project and publishable key.')

  const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY.trim(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await db.from('customer_product_expiries').select('id', { head: true })
    .limit(0).abortSignal(AbortSignal.timeout(15000))
  if (error) throw Error()
  console.log('Verified the server credential against the restricted expiry view.')

  const jwk = JSON.parse(env.COMPASS_DATABASE_SIGNING_JWK)
  if (!jwk.kid || !jwk.d || (jwk.key_ops && !jwk.key_ops.includes('sign')) ||
    (jwk.alg && jwk.alg !== 'ES256')) throw Error()
  const response = await fetch(url + '/auth/v1/.well-known/jwks.json', options)
  if (!response.ok) throw Error()
  const { keys } = await response.json()
  const published = keys.find(k => k.kid === jwk.kid && k.kty === 'EC' && k.crv === 'P-256' &&
    k.x === jwk.x && k.y === jwk.y && (!k.alg || k.alg === 'ES256') && (!k.use || k.use === 'sig'))
  if (!published) throw Error()
  const privateKey = await importJWK({ ...jwk, key_ops: ['sign'] }, 'ES256')
  const publicKey = await importJWK(published, 'ES256')
  const challenge = randomBytes(32)
  const algorithm = { name: 'ECDSA', hash: 'SHA-256' }
  const signature = await subtle.sign(algorithm, privateKey, challenge)
  if (!await subtle.verify(algorithm, publicKey, signature, challenge)) throw Error()
  console.log('Verified Compass signing against the published Supabase key.')
}

if (process.env.VERCEL_ENV === 'production' && ['m365', 'm365-optional'].includes(process.env.AUTH_MODE?.trim().toLowerCase())) {
  await checkProduction(process.env).catch(() => {
    console.error('Compass database check failed. Check production settings, key publication and Supabase availability.')
    process.exitCode = 1
  })
}
