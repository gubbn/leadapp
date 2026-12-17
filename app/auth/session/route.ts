import { NextResponse } from 'next/server'
import { getSettingsAccount } from '@/lib/userSettingsServer'
import { readAccountTheme } from '@/lib/userSettings'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

export async function GET(request: Request) {
  const denied = () => NextResponse.json({ error: 'Sign in again.' }, { status: 401, headers })
  if (request.headers.get('x-compass-session') !== '1') return denied()
  const account = await getSettingsAccount()
  if (!account) return denied()
  if (account.direct?.local) {
    return NextResponse.json({
      local: true, expires: account.direct.expires, id: account.user.id, theme: readAccountTheme(account.user.user_metadata),
    }, { headers })
  }
  let credentials = account.database
  if (!credentials) {
    // getSettingsAccount has already verified the password user with Supabase.
    const { data: { session } } = await account.supabase.auth.getSession()
    if (!session?.expires_at || session.user.id !== account.user.id) return denied()
    credentials = { token: session.access_token, expires: session.expires_at }
  }
  return NextResponse.json({
    ...credentials, id: account.user.id, theme: readAccountTheme(account.user.user_metadata),
  }, { headers })
}
