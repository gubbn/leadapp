import 'server-only'
import { staffLinks, uuid } from './authPolicy'
import { databaseKeyPublished } from './compassDatabase'

export function getAuthConfig() {
  const mode = process.env.AUTH_MODE?.trim().toLowerCase()
  const preview = mode === 'm365-preview' && process.env.NODE_ENV === 'development'
  const optional = mode === 'm365-optional'
  if (mode && mode !== 'password' && mode !== 'm365' && !optional && !preview) throw new Error('Invalid AUTH_MODE for this environment.')
  const shared = process.env.M365_SSO_USE_SHARED_CREDENTIAL === 'true'
  const tenantId = uuid(process.env.M365_SSO_TENANT_ID)
  const clientId = uuid(process.env.M365_SSO_CLIENT_ID)
  const clientSecret = shared
    ? (tenantId && clientId && tenantId === uuid(process.env.M365_TENANT_ID) && clientId === uuid(process.env.M365_CLIENT_ID)
      ? process.env.M365_CLIENT_SECRET?.trim() : undefined)
    : process.env.M365_SSO_CLIENT_SECRET?.trim()
  return {
    ssoEnabled: mode === 'm365', preview, optional, tenantId, clientId, clientSecret,
    localUserId: preview ? uuid(process.env.COMPASS_PREVIEW_USER_ID) : '',
    localLogin: preview ? process.env.COMPASS_PREVIEW_LOGIN?.trim().toLowerCase() ?? '' : '',
    masterUserId: uuid(process.env.AUTH_MASTER_USER_ID),
    sessionSecret: process.env.COMPASS_SESSION_SECRET?.trim() ?? '',
    groups: {
      users: uuid(process.env.ENTRA_GROUP_USERS),
      administrators: uuid(process.env.ENTRA_GROUP_ADMINISTRATORS),
    },
  }
}

export type AuthConfig = ReturnType<typeof getAuthConfig>

function microsoftConfigured(c: AuthConfig) {
  return Boolean(c.tenantId && c.clientId && c.clientSecret && c.sessionSecret.length >= 32 &&
    c.groups.users && c.groups.administrators && c.groups.users !== c.groups.administrators)
}

export function localConnection(c: AuthConfig) {
  return Boolean(c.preview && process.env.NODE_ENV === 'development' && c.localUserId &&
    c.localLogin && c.localUserId !== c.masterUserId && !process.env.ENTRA_ACCOUNT_MAP)
}

export function microsoftAvailable(c: AuthConfig) {
  if (localConnection(c)) return microsoftConfigured(c)
  if (c.optional) {
    return Boolean(microsoftConfigured(c) && process.env.COMPASS_DATABASE_SIGNING_JWK &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() &&
      (!process.env.AUTH_MASTER_USER_ID?.trim() || c.masterUserId) &&
      staffLinks(process.env.ENTRA_ACCOUNT_MAP, c.masterUserId))
  }
  return Boolean((c.ssoEnabled || c.preview) && microsoftConfigured(c) && c.masterUserId &&
    process.env.ENTRA_ACCOUNT_MAP && process.env.COMPASS_DATABASE_SIGNING_JWK)
}

export function groupCheckAvailable(c: AuthConfig, host: string | null) {
  return c.preview && process.env.NODE_ENV === 'development' && /^localhost(:\d+)?$/.test(host ?? '') &&
    microsoftConfigured(c)
}

// With a session key we can record a failed attempt even during a configuration
// outage. Check provider readiness when the user actually starts sign-in.
export function microsoftFirst(config: AuthConfig, host: string | null) {
  if (config.ssoEnabled || config.optional) return config.sessionSecret.length >= 32
  return localConnection(config) ? groupCheckAvailable(config, host) : microsoftAvailable(config)
}

export async function getLoginOptions(config = getAuthConfig(), host: string | null = null) {
  let microsoft = microsoftFirst(config, host) && microsoftAvailable(config)
  if (config.optional) {
    const origin = process.env.AUTH_APP_URL?.trim().replace(/\/$/, '')
    microsoft = Boolean(microsoft && host && origin === 'https://' + host && await databaseKeyPublished())
  }
  return { ssoEnabled: config.ssoEnabled, preview: config.preview, microsoft }
}

export function getAuthOrigin(request: Request) {
  const configured = process.env.AUTH_APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim()
  const host = request.headers.get('host') ?? ''
  if (process.env.NODE_ENV === 'development' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    return `${new URL(request.url).protocol}//${host}`
  }
  if (configured) {
    const url = new URL(configured)
    if (url.protocol !== 'https:' && !(process.env.NODE_ENV === 'development' && url.protocol === 'http:')) {
      throw new Error('The authentication app URL must use HTTPS.')
    }
    return url.origin
  }
  if (getAuthConfig().ssoEnabled || getAuthConfig().preview) throw new Error('Configure AUTH_APP_URL for Microsoft sign-in.')
  return new URL(request.url).origin
}
