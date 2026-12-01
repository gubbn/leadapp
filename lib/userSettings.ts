export const THEMES = ['light', 'dark', 'system'] as const
export const DIGEST_CADENCES = ['off', 'daily', 'weekly'] as const

export type ThemePreference = typeof THEMES[number]
export type DigestPreference = typeof DIGEST_CADENCES[number]
export type DigestCadence = Exclude<DigestPreference, 'off'>

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEMES.some((theme) => theme === value)
}

export function isDigestPreference(value: unknown): value is DigestPreference {
  return DIGEST_CADENCES.some((cadence) => cadence === value)
}
