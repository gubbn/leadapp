import type { AuthConfig } from './authConfig'

export function safeNextPath(value: string | null | undefined) {
  if (!value || value.length > 1200 || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(value)) return '/'
  const path = new URL(value, 'https://compass.invalid')
  if (path.pathname.startsWith('//') || /^\/(?:login|auth)(?:\/|$)/i.test(path.pathname)) return '/'
  return `${path.pathname}${path.search}${path.hash}`
}

export function uuid(value: unknown) {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) && !/^0{8}(-0{4}){3}-0{12}$/.test(id) ? id : ''
}

// This function accepts only verified Supabase claims from password sessions.
export function canUseEmergencyLogin(claims: { sub?: string; is_anonymous?: boolean; amr?: unknown }, master: string) {
  if (!master || claims.sub !== master || claims.is_anonymous || !Array.isArray(claims.amr)) return false
  const methods = claims.amr.map(entry => entry?.method)
  return methods.includes('password') && methods.every(m => ['password', 'totp', 'token_refresh'].includes(m))
}

export function entraPermissions(groupIds: unknown, groups: AuthConfig['groups']) {
  if (!Array.isArray(groupIds)) return null
  if (groups.users === groups.administrators) return null
  const ids = new Set(groupIds.map(uuid).filter(Boolean))
  const administrator = ids.has(groups.administrators)
  if (!administrator && !ids.has(groups.users)) return null
  return {
    administrator,
    role: administrator ? 'editor' : 'none',
    groups: [groups.users, groups.administrators].filter(id => ids.has(id)),
  } as const
}

// Bind an immutable Entra object ID to an existing Compass account, never by email.
export function staffLinks(mappings: string | undefined, master: string) {
  try {
    const map = JSON.parse(mappings?.trim() || '{}')
    if (!map || typeof map !== 'object' || Array.isArray(map)) return null
    const entries = Object.entries(map).map(([id, value]) => [uuid(id), uuid(value)])
    if (!entries.length || entries.some(([id, value]) => !id || !value || value === master)) return null
    const lookup = new Map(entries.map(([id, value]) => [id, value]))
    if (lookup.size !== entries.length || new Set(lookup.values()).size !== entries.length) return null
    return lookup
  } catch {
    return null
  }
}

export function accountIdFor(oid: string, mappings: string | undefined, master: string, optional = false) {
  if (!uuid(oid) || (!master && !optional)) return ''
  return staffLinks(mappings, master)?.get(uuid(oid)) ?? ''
}
