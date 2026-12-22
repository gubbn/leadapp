import { type NextRequest, NextResponse } from 'next/server'
import { getAuthConfig, getAuthOrigin, getLoginOptions, groupCheckAvailable, localConnection } from '@/lib/authConfig'
import { accountIdFor } from '@/lib/authPolicy'
import { beginConnection, checkCookie, checkLifetime, cookieOptions, createGroupCheck, createPasswordFallback,
  createWorkspaceSession, exchangeCode, fallbackCookie, fallbackLifetime, type FallbackReason, flowLifetime,
  linkCookie, sessionCookie, stateCookie, verifyFlow } from '@/lib/entra'
import { localAccount, localBinding } from '@/lib/previewDatabase'
import { createDatabaseClient, databaseToken, mappedUser } from '@/lib/compassDatabase'
import { createSupabaseServerClient } from '@/lib/supabaseServer'

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const config = getAuthConfig()
  const origin = getAuthOrigin(request)
  let next = '/'
  function finish(error?: string, checkResult?: string, ticket?: string) {
    const destination = new URL(error || checkResult || ticket ? '/login' : next, origin)
    if (error || checkResult || ticket) {
      destination.searchParams.set('next', next)
      if (error) destination.searchParams.set('error', error)
      if (checkResult) destination.searchParams.set('checked', '1')
      if (ticket) destination.searchParams.set('connect', '1')
    }
    const response = NextResponse.redirect(destination)
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.cookies.set(stateCookie, '', cookieOptions(origin, 0))
    response.cookies.set(fallbackCookie, '', cookieOptions(origin, 0))
    if (ticket) response.cookies.set(linkCookie, ticket, cookieOptions(origin, flowLifetime))
    if (checkResult) response.cookies.set(checkCookie, checkResult, { ...cookieOptions(origin, checkLifetime), path: '/login' })
    return response
  }

  const cookie = request.cookies.get(stateCookie)?.value
  if (!cookie) return finish('sso_failed')
  const flow = await verifyFlow(config, origin, cookie, params.get('state')).catch(() => null)
  if (!flow) return finish('sso_failed')
  const local = localConnection(config)
  const host = request.headers.get('host')
  next = flow.next
  const failed = async (reason: FallbackReason) => {
    const response = finish(reason)
    if (!flow.checkOnly) {
      response.cookies.set(fallbackCookie, await createPasswordFallback(config, reason), cookieOptions(origin, fallbackLifetime))
    }
    return response
  }
  const code = params.get('code')
  const error = params.get('error')
  if (error !== null || !code) {
    return !code && (error === 'server_error' || error === 'temporarily_unavailable') ? failed('sso_provider') : finish('sso_failed')
  }
  if (flow.checkOnly ? !groupCheckAvailable(config, host) : !(await getLoginOptions(config, host)).microsoft) {
    return failed('sso_unavailable')
  }

  try {
    const result = await exchangeCode(config, flow, code)
    if ('error' in result) return finish(flow.checkOnly || local ? result.error : 'access_denied')
    const { identity } = result
    if (flow.checkOnly) return finish(undefined, await createGroupCheck(config, identity))
    const id = local ? config.localUserId : accountIdFor(identity.oid, process.env.ENTRA_ACCOUNT_MAP, config.masterUserId, config.optional)
    let binding: string | undefined
    let credentials
    if (local) {
      const linked = await localBinding(config, identity.oid)
      if (linked === 'different') return finish('different_connection')
      if (linked) credentials = (await localAccount(config, identity.oid, linked))?.database
      if (!linked || !credentials) {
        // An address alone never grants access. Require fresh proof of both accounts.
        if (!result.matchesLocalLogin) return finish('account_mismatch')
        return finish(undefined, undefined, await beginConnection(config, identity, next))
      }
      binding = linked
    } else if (!id) {
      return finish('access_denied')
    } else if (!await mappedUser(id)) {
      return config.optional ? failed('sso_account') : finish('access_denied')
    }
    const principal = { ...identity, id, binding }

    // Confirm this project's Data API accepts our RLS token before setting a session.
    const { token } = credentials ?? await databaseToken(principal.id, principal.expires,
      principal.groups.includes(config.groups.administrators))
    const { error } = await createDatabaseClient(token).from('companies').select('id').limit(0)
    if (error) return failed('sso_database')
    const session = await createWorkspaceSession(config, principal)
    if (request.cookies.getAll().some(c => c.name.startsWith('sb-') && c.name.includes('-auth-token'))) {
      const previous = await createSupabaseServerClient()
      await previous.auth.signOut({ scope: 'local' })
    }
    const response = finish()
    response.cookies.set(sessionCookie, session, cookieOptions(origin, principal.expires - Math.floor(Date.now() / 1000)))
    return response
  } catch {
    // Never relay codes, tokens or provider diagnostics to the browser.
    return failed('sso_provider')
  }
}
