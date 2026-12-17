import { cookies, headers } from 'next/headers'
import { getAuthConfig, getLoginOptions, groupCheckAvailable } from '@/lib/authConfig'
import { checkCookie, linkCookie, pendingConnection, readGroupCheck } from '@/lib/entra'
import LoginForm from './LoginForm'

export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ checked?: string; connect?: string }> }) {
  const config = getAuthConfig()
  const host = (await headers()).get('host')
  const canCheck = groupCheckAvailable(config, host)
  const connect = canCheck && (await searchParams).connect === '1' &&
    await pendingConnection(config, (await cookies()).get(linkCookie)?.value)
  const result = canCheck && (await searchParams).checked === '1'
    ? await readGroupCheck(config, (await cookies()).get(checkCookie)?.value)
    : null
  return <LoginForm {...await getLoginOptions(config, host)} canCheck={canCheck} result={result}
    linkEmail={connect ? config.localLogin : null} />
}
