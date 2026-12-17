import { createClient } from '@supabase/supabase-js'
import type { ThemePreference } from './userSettings'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
if (!supabaseUrl?.startsWith('https://') || !supabaseAnonKey) throw Error('Invalid Supabase configuration')

type Session = { token?: string; local?: boolean; expires: number; id: string; theme?: ThemePreference }
const localMarker = 'compass-local-session'
let current: Session | null = null
let pending: Promise<Session | null> | undefined

// Database access only. Keep the short-lived token in memory and the actual
// Compass session in an HTTP-only cookie. Never cache credentials across SSR requests.
export async function browserSession() {
  if (typeof window === 'undefined') return null
  if (current && current.expires * 1000 > Date.now() + 30_000) return current
  if (!pending) {
    pending = fetch('/auth/session', { cache: 'no-store', headers: { 'x-compass-session': '1' } })
      .then(async response => {
        if (response.status === 401) return null
        if (!response.ok) throw Error('Could not load your Compass session.')
        const data: Session = await response.json()
        if ((!data.token && !data.local) || !data.id || !data.expires) throw Error('Invalid Compass session.')
        current = data
        return data
      }).finally(() => { pending = undefined })
  }
  return pending
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers)
      if (headers.get('authorization') !== 'Bearer ' + localMarker) return fetch(input, init)
      const url = new URL(input instanceof Request ? input.url : input)
      if (url.origin !== new URL(supabaseUrl).origin || !url.pathname.startsWith('/rest/v1/')) {
        throw Error('Unsupported local data request.')
      }
      headers.delete('authorization')
      headers.delete('apikey')
      headers.set('x-compass-data', '1')
      headers.set('x-compass-resource', url.pathname.slice('/rest/v1/'.length))
      return fetch('/auth/data' + url.search,
        { ...init, headers, credentials: 'same-origin', cache: 'no-store' })
    },
  },
  accessToken: async () => {
    // Supabase also invokes this during client construction for Realtime.
    if (typeof window === 'undefined' || window.location.pathname === '/login') return null
    const session = await browserSession()
    if (!session) throw Error('Your session has expired. Sign in to Compass again.')
    return session.local ? localMarker : session.token ?? null
  },
})
