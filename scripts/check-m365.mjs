import { existsSync } from 'node:fs'
import { importJWK } from 'jose'

// This is a local readiness check. Never output tokens, key material, email
// addresses, user IDs, or the OAuth redirect URL containing state/nonce.
const guid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const validId = value => guid.test(value) && !/^0{8}(-0{4}){3}-0{12}$/.test(value)
const check = (condition, label) => {
  console.log(condition ? 'OK     ' : 'MISSING', label)
  if (!condition) process.exitCode = 1
}

async function checkSetup() {
  if (existsSync('.env.development.local')) process.loadEnvFile('.env.development.local')
  const e = process.env
  const tenant = e.M365_SSO_TENANT_ID
  const client = e.M365_SSO_CLIENT_ID
  const shared = e.M365_SSO_USE_SHARED_CREDENTIAL === 'true'
  check(['m365', 'm365-preview'].includes(e.AUTH_MODE), 'Direct Microsoft sign-in mode')
  check(validId(tenant) && validId(client), 'Entra tenant and application IDs')
  check(shared ? tenant === e.M365_TENANT_ID && client === e.M365_CLIENT_ID && e.M365_CLIENT_SECRET : e.M365_SSO_CLIENT_SECRET,
    'Server credential for the configured Entra app')
  check(e.COMPASS_SESSION_SECRET?.length >= 32, 'Session encryption key')
  const groups = ['USERS', 'ADMINISTRATORS'].map(name => {
    const id = e['ENTRA_GROUP_' + name]?.toLowerCase()
    check(validId(id), 'ENTRA_GROUP_' + name)
    return id
  })
  if (groups.every(validId)) {
    check(groups[0] !== groups[1], 'Group IDs are distinct')
  }
  const emergency = e.AUTH_MASTER_USER_ID?.toLowerCase()
  const local = Boolean(e.AUTH_MODE === 'm365-preview' && e.COMPASS_PREVIEW_USER_ID && !e.ENTRA_ACCOUNT_MAP)
  if (local) {
    check(validId(e.COMPASS_PREVIEW_USER_ID) && e.COMPASS_PREVIEW_USER_ID.toLowerCase() !== emergency &&
      Boolean(e.COMPASS_PREVIEW_LOGIN?.trim()), 'Local connection limited to a configured Compass account')
    check(e.NEXT_PUBLIC_SUPABASE_ANON_KEY && e.NEXT_PUBLIC_SUPABASE_URL,
      'Database settings for local confirmation')
    console.log(existsSync('private/entra-preview/connection.jwe')
      ? 'INFO    Encrypted local connection file present. Test with Microsoft sign-in.'
      : 'NEXT    Sign in with Microsoft 365 and confirm your Compass password on localhost.')
  }
  const rollout = (condition, label) => {
    if (local && !condition) console.log('LIVE    Pending for production only -', label)
    else check(condition, label)
  }
  rollout(validId(emergency), 'Emergency account UUID')
  let links = []
  try { links = Object.entries(JSON.parse(e.ENTRA_ACCOUNT_MAP)) } catch {}
  rollout(links.length && links.every(([oid, id]) => validId(oid) && validId(id) && id.toLowerCase() !== emergency) &&
    new Set(links.map(([, id]) => id.toLowerCase())).size === links.length, 'Unique staff account links')
  let signingKey
  try {
    const jwk = JSON.parse(e.COMPASS_DATABASE_SIGNING_JWK)
    if (jwk.kid && jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.d &&
        (!jwk.key_ops || jwk.key_ops.includes('sign')) && (!jwk.alg || jwk.alg === 'ES256')) {
      const key = await importJWK({ ...jwk, key_ops: ['sign'] }, 'ES256')
      if (key.type === 'private') signingKey = jwk
    }
  } catch {}
  rollout(signingKey, 'Local ES256 database signing key')
  if (signingKey && e.NEXT_PUBLIC_SUPABASE_URL) {
    const uri = new URL('/auth/v1/.well-known/jwks.json', e.NEXT_PUBLIC_SUPABASE_URL)
    const response = await fetch(uri, { redirect: 'error', signal: AbortSignal.timeout(10000) })
    const { keys } = await response.json()
    rollout(keys?.some(k => ['kid','kty','crv','x','y'].every(name => signingKey[name] === k[name])),
      'Matching database public key in Supabase')
  }

  const app = 'http://localhost:3000'
  async function verifyRedirect(checkOnly) {
    const start = await fetch(app + '/auth/microsoft' + (checkOnly ? '?check=1' : ''), {
      redirect: 'manual', signal: AbortSignal.timeout(30000),
    })
    const url = new URL(start.headers.get('location') || '/', app)
    const query = url.searchParams
    check(url.origin === 'https://login.microsoftonline.com' &&
      url.pathname === '/' + tenant + '/oauth2/v2.0/authorize' && query.get('client_id') === client &&
      query.get('redirect_uri') === app + '/auth/callback' && query.get('code_challenge_method') === 'S256' &&
      query.get('code_challenge')?.length === 43 && query.has('state') && query.has('nonce') &&
      (!checkOnly || query.get('prompt') === 'select_account'),
    (checkOnly ? 'Local group check' : 'Workspace sign-in') + ' redirect with PKCE, state and nonce')
  }
  if (e.AUTH_MODE === 'm365-preview') await verifyRedirect(true)
  await verifyRedirect(false)
  if (!process.exitCode && !local) console.log('Next, test an assigned staff account and the emergency account in separate browsers.')
}

checkSetup().catch(() => {
  console.error('Could not finish the local configuration checks. Verify Docker, the database URL and connectivity.')
  process.exitCode = 1
})
