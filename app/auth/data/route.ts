import { type NextRequest } from 'next/server'
import { getAuthConfig, getAuthOrigin, groupCheckAvailable, localConnection } from '@/lib/authConfig'
import { readWorkspaceSession, sessionCookie } from '@/lib/entra'
import { localAccount } from '@/lib/previewDatabase'

// Forward only PostgREST table and function requests, always under the linked
// user's row-level policies. No caller-supplied credentials, schema or destination.
async function data(request: NextRequest) {
  const c = getAuthConfig()
  const host = request.headers.get('host')
  const origin = request.headers.get('origin')
  const readOnly = ['GET', 'HEAD'].includes(request.method)
  const resource = request.headers.get('x-compass-resource') ?? ''
  const denied = () => Response.json({ message: 'Sign in to Compass again.' }, { status: 401 })
  if (!localConnection(c) || !groupCheckAvailable(c, host) || request.headers.get('x-compass-data') !== '1' ||
      ((!readOnly || origin) && origin !== getAuthOrigin(request)) ||
      !/^(?:rpc\/)?[a-zA-Z_][a-zA-Z_0-9]*$/.test(resource)) return denied()
  const session = await readWorkspaceSession(c, request.cookies.get(sessionCookie)?.value)
  if (!session?.local) return denied()
  const account = await localAccount(c, session.local.oid, session.local.binding, session)
  if (!account || account.user.id !== session.id) return denied()

  const target = new URL('/rest/v1/' + resource, process.env.NEXT_PUBLIC_SUPABASE_URL!)
  target.search = request.nextUrl.search
  const headers = new Headers({ apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, authorization: 'Bearer ' + account.database.token })
  for (const name of ['accept', 'content-type', 'prefer', 'range', 'range-unit']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  const result = await fetch(target, {
    method: request.method, headers, body: readOnly ? undefined : await request.arrayBuffer(),
    cache: 'no-store', redirect: 'error', signal: request.signal,
  })
  const output = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  for (const name of ['content-type', 'content-range', 'preference-applied']) {
    const value = result.headers.get(name)
    if (value) output.set(name, value)
  }
  return new Response(result.body, { status: result.status, statusText: result.statusText, headers: output })
}

export { data as GET, data as HEAD, data as PATCH, data as POST, data as DELETE, data as PUT }
