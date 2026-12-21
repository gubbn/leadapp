import { NextResponse } from 'next/server'
import { getAuthConfig, getAuthOrigin, getLoginOptions, groupCheckAvailable, microsoftFirst } from '@/lib/authConfig'
import { safeNextPath } from '@/lib/authPolicy'
import { beginSignIn, checkCookie, cookieOptions, createPasswordFallback, fallbackCookie, fallbackLifetime, flowLifetime, linkCookie, stateCookie } from '@/lib/entra'

export async function GET(request: Request) {
  const origin = getAuthOrigin(request)
  const params = new URL(request.url).searchParams
  const next = safeNextPath(params.get('next'))
  const checkOnly = params.get('check') === '1'
  const config = getAuthConfig()
  const host = request.headers.get('host')
  if (checkOnly ? !groupCheckAvailable(config, host) : !(await getLoginOptions(config, host)).microsoft) {
    const failure = new URL('/login', origin)
    failure.searchParams.set('error', 'sso_unavailable')
    failure.searchParams.set('next', next)
    const response = NextResponse.redirect(failure)
    response.headers.set('Cache-Control', 'no-store')
    response.cookies.set(stateCookie, '', cookieOptions(origin, 0))
    if (!checkOnly && host === new URL(origin).host && microsoftFirst(config, host)) {
      response.cookies.set(fallbackCookie, await createPasswordFallback(config, 'sso_unavailable'), cookieOptions(origin, fallbackLifetime))
    } else {
      response.cookies.set(fallbackCookie, '', cookieOptions(origin, 0))
    }
    return response
  }
  const { url, cookie } = await beginSignIn(config, origin, next, checkOnly)
  const response = NextResponse.redirect(url)
  response.cookies.set(fallbackCookie, '', cookieOptions(origin, 0))
  if (config.preview) response.cookies.set(checkCookie, '', { ...cookieOptions(origin, 0), path: '/login' })
  if (config.preview) response.cookies.set(linkCookie, '', cookieOptions(origin, 0))
  response.cookies.set(stateCookie, cookie, cookieOptions(origin, flowLifetime))
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}
