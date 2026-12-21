import { NextResponse } from 'next/server'
import { getAuthOrigin } from '@/lib/authConfig'
import { fallbackCookie, linkCookie, sessionCookie, stateCookie } from '@/lib/entra'
import { createSupabaseServerClient } from '@/lib/supabaseServer'

export async function POST(request: Request) {
  if (request.headers.get('origin') !== getAuthOrigin(request)) {
    return NextResponse.json({ error: 'Invalid sign-out request.' }, { status: 403 })
  }
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  response.cookies.delete(sessionCookie)
  response.cookies.delete(stateCookie)
  response.cookies.delete(linkCookie)
  response.cookies.delete(fallbackCookie)
  const supabase = await createSupabaseServerClient()
  await supabase.auth.signOut({ scope: 'local' })
  return response
}
