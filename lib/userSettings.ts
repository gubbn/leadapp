export const THEMES = ['light', 'dark', 'system'] as const
export const DIGEST_CADENCES = ['off', 'daily', 'weekly'] as const
export const ACCOUNT_THEME_KEY = 'compass_theme'
export const DEFAULT_DIGEST_TIME = '09:00'
export const DIGEST_PREFERENCE_COLUMNS = 'digest_cadence,daily_digest_time,weekly_digest_time'

export type ThemePreference = typeof THEMES[number]
export type DigestPreference = typeof DIGEST_CADENCES[number]
export type DigestCadence = Exclude<DigestPreference, 'off'>
export type DigestTimes = Record<DigestCadence, string | null>

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEMES.some((theme) => theme === value)
}

export function readAccountTheme(metadata?: Record<string, unknown> | null): ThemePreference | null {
  const value = metadata?.[ACCOUNT_THEME_KEY]
  return isThemePreference(value) ? value : null
}

export function isDigestPreference(value: unknown): value is DigestPreference {
  return DIGEST_CADENCES.some((cadence) => cadence === value)
}

export function isDigestTime(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
}

type StoredDigestTimes = {
  digest_cadence?: unknown
  daily_digest_time?: string | null
  weekly_digest_time?: string | null
}

export function readDigestTimes(settings: StoredDigestTimes | null, fallback: DigestPreference = 'off'): DigestTimes {
  if (settings && 'daily_digest_time' in settings) {
    return { daily: settings.daily_digest_time?.slice(0, 5) ?? null, weekly: settings.weekly_digest_time?.slice(0, 5) ?? null }
  }
  const cadence = isDigestPreference(settings?.digest_cadence) ? settings.digest_cadence : fallback
  return { daily: cadence === 'daily' ? DEFAULT_DIGEST_TIME : null, weekly: cadence === 'weekly' ? DEFAULT_DIGEST_TIME : null }
}

export function isDigestTimesSchemaMissing(error: { code: string; message: string } | null) {
  return error && ['42703', 'PGRST204'].includes(error.code) && /(?:daily|weekly)_digest_time/.test(error.message)
}
