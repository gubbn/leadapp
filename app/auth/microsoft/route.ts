import { NextResponse } from 'next/server'
import { getAuthConfig, getAuthOrigin, groupCheckAvailable, localConnection, microsoftAvailable } from '@/lib/authConfig'
import { safeNextPath } from '@/lib/authPolicy'
import { beginSignIn, checkCookie, cookieOptions, flowLifetime, linkCookie, stateCookie } from '@/lib/entra'

export async function GET(request: Request) {
  const origin = getAuthOrigin(request)
  const params = new URL(request.url).searchParams
  const next = safeNextPath(params.get('next'))
  const checkOnly = params.get('check') === '1'
  const config = getAuthConfig()
  if ((checkOnly || localConnection(config)) ? !groupCheckAvailable(config, request.headers.get('host')) : !microsoftAvailable(config)) {
    const failure = new URL('/login', origin)
    failure.searchParams.set('error', 'sso_unavailable')
    failure.searchParams.set('next', next)
    return NextResponse.redirect(failure)
  }
  const { url, cookie } = await beginSignIn(config, origin, next, checkOnly)
  const response = NextResponse.redirect(url)
  if (config.preview) response.cookies.set(checkCookie, '', { ...cookieOptions(origin, 0), path: '/login' })
  if (config.preview) response.cookies.set(linkCookie, '', cookieOptions(origin, 0))
  response.cookies.set(stateCookie, cookie, cookieOptions(origin, flowLifetime))
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}
