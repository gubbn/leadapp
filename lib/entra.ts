import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { type AuthConfig, localConnection, microsoftAvailable } from './authConfig'
import { localBinding } from './previewDatabase'
import { accountIdFor, entraPermissions, safeNextPath, uuid } from './authPolicy'

export const sessionCookie = 'compass-entra'
export const stateCookie = 'compass-signin'
export const linkCookie = 'compass-connect'
export const checkCookie = 'compass-group-check'
export const fallbackCookie = 'compass-retry'
export const fallbackLifetime = 300
export const checkLifetime = 120
export const flowLifetime = 600
const random = () => randomBytes(32).toString('base64url')
const hash = (value: string) => createHash('sha256').update(value).digest()
const tenant = (config: AuthConfig) => 'https://login.microsoftonline.com/' + config.tenantId

export function cookieOptions(origin: string, maxAge: number) {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: origin.startsWith('https://'), maxAge }
}

function key(config: AuthConfig) {
  if (config.sessionSecret.length < 32) throw Error('Missing session encryption key')
  return hash(config.sessionSecret)
}

type Purpose = 'signin' | 'session' | 'group-check' | 'connect' | 'password-fallback'

function envelope(config: AuthConfig, purpose: Purpose, data: Record<string, unknown>, expires: number) {
  return new EncryptJWT(data).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer('compass:' + config.tenantId).setAudience(config.clientId + ':' + purpose)
    .setIssuedAt().setExpirationTime(expires).encrypt(key(config))
}

async function open(config: AuthConfig, purpose: Purpose, token: string) {
  const { payload } = await jwtDecrypt(token, key(config), {
    issuer: 'compass:' + config.tenantId, audience: config.clientId + ':' + purpose,
    keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'], requiredClaims: ['exp', 'iat'],
  })
  return payload
}

// Allows a password attempt for a few minutes. This is never a workspace session.
export type FallbackReason = 'sso_unavailable' | 'sso_provider' | 'sso_database' | 'sso_account'

export function createPasswordFallback(config: AuthConfig, reason: FallbackReason) {
  return envelope(config, 'password-fallback', { reason, strict: config.ssoEnabled },
    Math.floor(Date.now() / 1000) + fallbackLifetime)
}

export async function readPasswordFallback(config: AuthConfig, token?: string) {
  if (!token) return null
  try {
    const { reason, strict } = await open(config, 'password-fallback', token)
    return strict === config.ssoEnabled && typeof reason === 'string' ? reason : null
  } catch {
    return null
  }
}

export async function beginSignIn(config: AuthConfig, origin: string, next: string, checkOnly = false) {
  const verifier = random()
  const nonce = random()
  const state = random()
  const redirect = origin + '/auth/callback'
  const url = new URL(tenant(config) + '/oauth2/v2.0/authorize')
  url.search = new URLSearchParams({
    client_id: config.clientId, scope: 'openid profile email', response_type: 'code',
    response_mode: 'query', redirect_uri: redirect, nonce, state, code_challenge_method: 'S256',
    code_challenge: hash(verifier).toString('base64url'),
  }).toString()
  if (checkOnly || localConnection(config)) url.searchParams.set('prompt', 'select_account')
  const cookie = await envelope(config, 'signin', { state, nonce, verifier, redirect, next: safeNextPath(next), checkOnly },
    Math.floor(Date.now() / 1000) + flowLifetime)
  return { url, cookie }
}

export async function verifyFlow(config: AuthConfig, origin: string, token: string, state: string | null) {
  const flow = await open(config, 'signin', token)
  if (!state || flow.state !== state || typeof flow.nonce !== 'string' || typeof flow.verifier !== 'string' ||
      flow.redirect !== origin + '/auth/callback') throw Error('Invalid login state')
  return { verifier: flow.verifier, nonce: flow.nonce, redirect: String(flow.redirect), next: safeNextPath(String(flow.next)),
    checkOnly: flow.checkOnly === true }
}

let cached: { url: string; resolve: JWTVerifyGetKey } | undefined
function microsoftKeys(config: AuthConfig) {
  const url = tenant(config) + '/discovery/v2.0/keys'
  if (cached?.url !== url) cached = { url, resolve: createRemoteJWKSet(new URL(url)) }
  return cached.resolve
}

export async function exchangeCode(config: AuthConfig, flow: Awaited<ReturnType<typeof verifyFlow>>, code: string) {
  if (!config.clientSecret) throw Error('Microsoft sign-in unavailable')
  const result = await fetch(tenant(config) + '/oauth2/v2.0/token', {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: flow.redirect, code_verifier: flow.verifier, code,
    }),
  })
  const body = await result.json()
  if (!result.ok || typeof body.id_token !== 'string') {
    // Provider responses may contain identifiers. Keep only the numeric diagnostic.
    const number = body.error_codes?.[0]
    if (Number.isSafeInteger(number)) console.warn('Microsoft sign-in failed', 'AADSTS' + number)
    if (body.error === 'invalid_grant' || body.error === 'access_denied' || body.error === 'invalid_request') {
      return { error: 'sso_failed' } as const
    }
    throw Error('Microsoft exchange failed')
  }
  return verifyMicrosoft(config, body.id_token, flow.nonce)
}

type Identity = { oid: string; groups: string[]; expires: number }
type MicrosoftResult =
  | { identity: Identity; matchesLocalLogin: boolean }
  | { error: 'sso_failed' | 'group_claim_overage' | 'group_claim_missing' | 'group_claim_format' | 'group_check_failed' }

export async function verifyMicrosoft(config: AuthConfig, token: string, nonce: string, resolve = microsoftKeys(config)): Promise<MicrosoftResult> {
  const { payload } = await jwtVerify(token, resolve, {
    issuer: tenant(config) + '/v2.0', audience: config.clientId, algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'nbf', 'sub', 'oid', 'tid', 'nonce'], maxTokenAge: '10 minutes',
  })
  if (payload.nonce !== nonce || payload.tid !== config.tenantId || payload.aud !== config.clientId ||
      payload.ver !== '2.0' || !uuid(payload.oid)) return { error: 'sso_failed' }
  if (payload.hasgroups || (payload._claim_names && typeof payload._claim_names === 'object' && 'groups' in payload._claim_names)) {
    return { error: 'group_claim_overage' }
  }
  if (payload.groups == null || (Array.isArray(payload.groups) && !payload.groups.length)) return { error: 'group_claim_missing' }
  if (!Array.isArray(payload.groups) || !payload.groups.some(uuid)) return { error: 'group_claim_format' }
  const permissions = entraPermissions(payload.groups, config.groups)
  if (!permissions) return { error: 'group_check_failed' }
  const names = [payload.preferred_username, payload.email]
  const matchesLocalLogin = names.some(n => typeof n === 'string' && n.trim().toLowerCase() === config.localLogin)
  return { matchesLocalLogin, identity: {
    oid: uuid(payload.oid), groups: permissions.groups, expires: Math.min(payload.exp!, Math.floor(Date.now() / 1000) + 3600),
  } }
}

// A diagnostic result has its own audience, no Compass user ID and no database token.
export function createGroupCheck(config: AuthConfig, { oid, groups, expires }: Identity) {
  return envelope(config, 'group-check', { oid, groups }, Math.min(expires, Math.floor(Date.now() / 1000) + checkLifetime))
}

export async function readGroupCheck(config: AuthConfig, token?: string) {
  if (!config.preview || !token) return null
  try {
    const { oid, groups } = await open(config, 'group-check', token)
    const permissions = entraPermissions(groups, config.groups)
    return permissions && uuid(oid) ? { oid: uuid(oid), administrator: permissions.administrator } : null
  } catch {
    return null
  }
}

// This ticket can only open the password confirmation form. It is never a session.
export function beginConnection(config: AuthConfig, identity: Identity, next: string) {
  return envelope(config, 'connect', { ...identity, sub: config.localUserId, next: safeNextPath(next) },
    Math.min(identity.expires, Math.floor(Date.now() / 1000) + flowLifetime))
}

export async function pendingConnection(config: AuthConfig, ticket?: string) {
  if (!ticket || !localConnection(config)) return null
  try {
    const { sub, oid, groups, expires, next } = await open(config, 'connect', ticket)
    const permissions = entraPermissions(groups, config.groups)
    if (!permissions || !uuid(oid) || sub !== config.localUserId || typeof expires !== 'number' ||
      expires <= Date.now() / 1000 || typeof next !== 'string') return null
    return { oid: uuid(oid), groups: permissions.groups, expires, next: safeNextPath(next) }
  } catch {
    return null
  }
}

export async function createWorkspaceSession(config: AuthConfig, principal: Identity & { id: string; binding?: string }) {
  const { oid, id, groups, expires, binding } = principal
  return envelope(config, 'session', { oid, sub: id, groups, binding }, expires)
}

export async function readWorkspaceSession(config: AuthConfig, token?: string) {
  if (!token || !microsoftAvailable(config)) return null
  try {
    const { oid, sub, groups, exp, binding } = await open(config, 'session', token)
    const local = localConnection(config)
    const id = local ? config.localUserId : accountIdFor(uuid(oid), process.env.ENTRA_ACCOUNT_MAP, config.masterUserId, config.optional)
    const permissions = entraPermissions(groups, config.groups)
    if (!permissions || !id || id !== sub || !exp) return null
    if (local && (!uuid(binding) || !uuid(oid) || await localBinding(config, uuid(oid)) !== binding)) return null
    if (!local && binding !== undefined) return null
    return { id, expires: exp, role: permissions.role, administrator: permissions.administrator,
      local: local ? { oid: uuid(oid), binding: uuid(binding) } : null }
  } catch {
    return null
  }
}
