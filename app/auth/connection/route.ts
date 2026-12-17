import { type NextRequest, NextResponse } from 'next/server'
import { getAuthConfig, getAuthOrigin, groupCheckAvailable, localConnection } from '@/lib/authConfig'
import { cookieOptions, createWorkspaceSession, linkCookie, pendingConnection, readWorkspaceSession, sessionCookie } from '@/lib/entra'
import { connectLocal, disconnectLocal } from '@/lib/previewDatabase'
import { createSupabaseServerClient } from '@/lib/supabaseServer'

export async function POST(request: NextRequest) {
  const config = getAuthConfig()
  const origin = getAuthOrigin(request)
  const headers = { 'Cache-Control': 'private, no-store' }
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers })
  if (!localConnection(config) || !groupCheckAvailable(config, request.headers.get('host')) ||
      request.headers.get('origin') !== origin) return fail('Local connection unavailable.', 403)

  if (request.nextUrl.searchParams.get('disconnect') === '1') {
    const session = await readWorkspaceSession(config, request.cookies.get(sessionCookie)?.value)
    if (!session?.local || !await disconnectLocal(config, session.local.oid, session.local.binding)) {
      return fail('Sign in with Microsoft 365 to disconnect this account.', 403)
    }
    const response = NextResponse.redirect(new URL('/login', origin), 303)
    response.cookies.delete(sessionCookie)
    response.cookies.delete(linkCookie)
    return response
  }

  const pending = await pendingConnection(config, request.cookies.get(linkCookie)?.value)
  if (!pending) return fail('Please sign in with Microsoft 365 again.', 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Invalid request.', 400)
  try {
    const body = await request.json()
    if (typeof body.password !== 'string' || !body.password || body.password.length > 4096) {
      return fail('Enter your existing Compass password.', 400)
    }
    const binding = await connectLocal(config, pending.oid, body.password)
    if (!binding) return fail('Could not confirm your Compass account. Check your password and try again.', 401)
    if (request.cookies.getAll().some(c => c.name.startsWith('sb-') && c.name.includes('-auth-token'))) {
      const old = await createSupabaseServerClient()
      await old.auth.signOut({ scope: 'local' })
    }
    const session = await createWorkspaceSession(config, { ...pending, binding, id: config.localUserId })
    const response = NextResponse.json({ next: pending.next }, { headers })
    response.cookies.set(sessionCookie, session, cookieOptions(origin, pending.expires - Math.floor(Date.now() / 1000)))
    response.cookies.delete(linkCookie)
    return response
  } catch {
    return fail('Could not connect your Compass database session. Please retry Microsoft sign-in.', 503)
  }
}
