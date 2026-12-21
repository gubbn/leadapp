import { type NextRequest, NextResponse } from 'next/server'
import { getAuthConfig, getAuthOrigin, microsoftFirst } from '@/lib/authConfig'
import { canUseEmergencyLogin } from '@/lib/authPolicy'
import { fallbackCookie, linkCookie, readPasswordFallback, sessionCookie } from '@/lib/entra'
import { createSupabaseServerClient } from '@/lib/supabaseServer'

export async function POST(request: NextRequest) {
  // Passwords are accepted only from this app's own login form.
  if (request.headers.get('origin') !== getAuthOrigin(request)) {
    return NextResponse.json({ error: 'Invalid sign-in request.' }, { status: 403 })
  }
  const config = getAuthConfig()
  if (microsoftFirst(config, request.headers.get('host')) && !await readPasswordFallback(config, request.cookies.get(fallbackCookie)?.value)) {
    return NextResponse.json({ error: 'Please sign in with Microsoft 365 again.' }, { status: 403 })
  }
  if (config.ssoEnabled && !config.masterUserId) {
    return NextResponse.json({ error: 'Sign-in is unavailable. Please contact your administrator.' }, { status: 503 })
  }
  try {
    const body = await request.json()
    if (typeof body.email !== 'string' || typeof body.password !== 'string' || !body.email.trim() || !body.password) {
      return NextResponse.json({ error: 'Enter your email address and password.' }, { status: 400 })
    }
    const supabase = await createSupabaseServerClient()
    const { data, error } = await supabase.auth.signInWithPassword({ email: body.email.trim(), password: body.password })
    if (error || !data.user) {
      return NextResponse.json({ error: 'Sign-in failed. Check your email address and password.' }, { status: 401 })
    }
    if (config.ssoEnabled) {
      const claims = await supabase.auth.getClaims()
      if (claims.error || claims.data?.claims.sub !== data.user.id || data.user.id !== config.masterUserId || !canUseEmergencyLogin(claims.data.claims, config.masterUserId)) {
        await supabase.auth.signOut({ scope: 'local' })
        return NextResponse.json({ error: 'Please sign in with Microsoft 365.' }, { status: 403 })
      }
    }
    const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    response.cookies.delete(sessionCookie)
    response.cookies.delete(linkCookie)
    response.cookies.delete(fallbackCookie)
    return response
  } catch {
    return NextResponse.json({ error: 'Sign-in is temporarily unavailable. Please try again.' }, { status: 503 })
  }
}
