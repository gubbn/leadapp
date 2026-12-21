import { cookies, headers } from 'next/headers'
import { getAuthConfig, groupCheckAvailable, microsoftFirst } from '@/lib/authConfig'
import { safeNextPath } from '@/lib/authPolicy'
import { checkCookie, fallbackCookie, linkCookie, pendingConnection, readGroupCheck, readPasswordFallback } from '@/lib/entra'
import LoginForm from './LoginForm'

export const dynamic = 'force-dynamic'

type Params = { checked?: string; connect?: string; error?: string; next?: string }

export default async function LoginPage({ searchParams }: { searchParams: Promise<Params> }) {
  const config = getAuthConfig()
  const params = await searchParams
  const jar = await cookies()
  const host = (await headers()).get('host')
  const microsoft = microsoftFirst(config, host)
  const canCheck = groupCheckAvailable(config, host)
  const connect = canCheck && params.connect === '1' && await pendingConnection(config, jar.get(linkCookie)?.value)
  const result = canCheck && params.checked === '1'
    ? await readGroupCheck(config, jar.get(checkCookie)?.value)
    : null
  const error = typeof params.error === 'string' ? params.error : undefined
  const next = safeNextPath(typeof params.next === 'string' ? params.next : null)
  const allowPassword = !microsoft || Boolean(error && error === await readPasswordFallback(config, jar.get(fallbackCookie)?.value))
  return <LoginForm microsoft={microsoft} ssoEnabled={config.ssoEnabled} preview={config.preview}
    next={next} error={error} allowPassword={allowPassword} canCheck={canCheck} result={result}
    linkEmail={connect ? config.localLogin : null} />
}
