'use client'

import { Suspense, useState } from 'react'
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { ArrowRight, CheckCircle2, LockKeyhole, Radar, ShieldCheck } from 'lucide-react'
import { safeNextPath } from '@/lib/authPolicy'

type LoginOptions = {
  ssoEnabled: boolean
  microsoft: boolean
  preview: boolean
  canCheck: boolean
  linkEmail: string | null
  result: { oid: string; administrator: boolean } | null
}

export default function LoginForm(props: LoginOptions) {
  return (
    <Suspense fallback={<LoginLoading />}>
      <LoginContent {...props} />
    </Suspense>
  )
}

function LoginContent({ ssoEnabled, microsoft, preview, canCheck, result, linkEmail }: LoginOptions) {
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [showMasterLogin, setShowMasterLogin] = useState(false)
  const next = safeNextPath(searchParams.get('next'))
  const signInErrors: Record<string, string> = {
    sso_unavailable: 'Microsoft 365 sign-in is unavailable. Please contact your administrator.',
    sso_provider: 'Compass couldn’t complete the connection to Microsoft 365. Ask your administrator to check the sign-in configuration.',
    sso_database: 'Microsoft sign-in succeeded, but Compass could not connect to the database. Contact your administrator.',
    sso_failed: 'Microsoft 365 sign-in did not complete. Please try again.',
    sso_account: 'Microsoft verified your identity, but Compass could not verify the linked account. Use Compass password and ask your administrator to check database access.',
    account_mismatch: 'Choose the Microsoft work account that matches your existing Compass login.',
    different_connection: 'This computer is connected to a different Microsoft account. Choose the account you connected, or disconnect it in Compass Settings before switching.',
    group_claim_missing: 'Microsoft sent no groups. In the Compass app registration, add a groups claim to the ID token. If you use assigned groups, check the enterprise app assignments and direct membership.',
    group_claim_overage: 'Microsoft omitted the group list because there are too many memberships. Assign both Compass groups to the enterprise app and select Groups assigned to the application in Token configuration.',
    group_claim_format: 'Microsoft sent groups without Object IDs. Under Token configuration, choose Group ID for the ID token.',
    group_check_failed: 'Microsoft returned group IDs, but neither Compass group matched. Check which account you chose and its direct membership in Compass-Administrators or Compass-Users.',
    access_denied: 'This Microsoft account does not have Compass access. Ask your administrator to check your group membership and account link.',
  }
  const displayedError = errorMessage || signInErrors[searchParams.get('error') || ''] || ''

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSigningIn(true)
    setErrorMessage('')

    try {
      const response = await fetch(linkEmail ? '/auth/connection' : '/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(linkEmail ? { password } : { email, password }),
      })
      const result = await response.json()
      if (!response.ok) {
        setErrorMessage(result.error || 'Sign-in failed. Please try again.')
        setIsSigningIn(false)
        return
      }
      setPassword('')
      window.location.assign(linkEmail ? safeNextPath(result.next) : next)
    } catch {
      setErrorMessage('Sign-in is temporarily unavailable. Please try again.')
      setIsSigningIn(false)
    }
  }

  return (
    <main className="grid min-h-screen bg-stone-950 text-white lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden min-h-screen overflow-hidden border-r border-white/10 p-10 lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -left-48 -top-48 h-[36rem] w-[36rem] rounded-full bg-red-600/20 blur-3xl" />
          <Radar className="absolute -bottom-24 -right-24 h-[34rem] w-[34rem] rotate-12 text-white/[0.035]" strokeWidth={0.45} />
          <div className="absolute inset-x-0 top-1/2 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        </div>

        <div className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-stone-900 ring-1 ring-white/10 shadow-[0_12px_35px_rgba(221,63,39,0.22)]">
            <Image src="/compass-screen-logo.svg" alt="" width={44} height={44} priority />
          </span>
          <div>
            <p className="text-base font-black">Fixing IT</p>
            <p className="mt-0.5 text-[0.62rem] font-bold uppercase tracking-[0.22em] text-stone-400">Compass</p>
          </div>
        </div>

        <div className="relative max-w-2xl">
          <p className="text-[0.68rem] font-black uppercase tracking-[0.24em] text-red-400">One focused workspace</p>
          <h1 className="mt-5 text-5xl font-black leading-[1.02] tracking-[-0.05em] xl:text-7xl">
            Relationships.<br />
            Revenue.<br />
            <span className="text-red-500">Momentum.</span>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-8 text-stone-400">
            The daily operating system for turning conversations into lasting customer relationships.
          </p>
        </div>

        <div className="relative flex flex-wrap gap-x-7 gap-y-3 text-xs font-bold text-stone-400">
          <span className="inline-flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-400" />Relationship context</span>
          <span className="inline-flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-400" />Pipeline clarity</span>
          <span className="inline-flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-400" />Campaign rhythm</span>
        </div>
      </section>

      <section className="relative flex min-h-screen items-center justify-center bg-stone-50 px-5 py-10 text-stone-950 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-stone-950 ring-1 ring-stone-800">
              <Image src="/compass-screen-logo.svg" alt="" width={40} height={40} priority />
            </span>
            <div>
              <p className="font-black">Fixing IT</p>
              <p className="text-[0.6rem] font-bold uppercase tracking-[0.2em] text-stone-500">Compass</p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[0.65rem] font-black uppercase tracking-[0.16em] text-stone-600 shadow-sm">
            <ShieldCheck size={14} className="text-red-600" />
            Private workspace
          </div>
          <h2 className="mt-5 text-4xl font-black tracking-[-0.04em] text-stone-950">{linkEmail ? 'Connect your account' : 'Welcome back.'}</h2>
          {linkEmail ? (
            <div className="mt-5 rounded-xl border border-stone-200 bg-white p-4 text-sm leading-6 text-stone-600">
              <strong className="flex items-center gap-2 text-emerald-800"><CheckCircle2 size={17} /> Microsoft 365 verified</strong>
              <p className="mt-2">Confirm your Compass password once to connect your existing data. This server will keep an encrypted database session for up to 30 days. You can disconnect in Settings.</p>
            </div>
          ) : <p className="mt-3 text-sm leading-6 text-stone-600">Sign in to pick up where you left off.</p>}

          {displayedError ? (
            <p role="alert" className="mt-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700">
              <LockKeyhole size={17} className="mt-0.5 shrink-0" />
              {displayedError}
            </p>
          ) : null}

          {!linkEmail && canCheck && (!microsoft || result) ? (
            <div className="mt-6 rounded-xl border border-stone-200 bg-white p-4 text-sm leading-6 text-stone-600">
              {result ? (
                <div role="status">
                  <strong className="flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 size={17} /> Microsoft 365 group verified
                  </strong>
                  <p className="mt-1">{result.administrator
                    ? 'Compass-Administrators can view and edit the price list.'
                    : 'Compass-Users can use quotes. The internal price list is restricted.'}</p>
                  <p className="mt-3 text-xs font-bold">Your Entra user Object ID</p>
                  <code className="block select-all break-all text-xs text-stone-950">{result.oid}</code>
                  <p className="mt-3">The check is complete. Sign in separately to enter Compass.</p>
                </div>
              ) : (
                <p><strong className="block text-stone-950">Microsoft 365 setup</strong>
                  Check your Entra group and pricing permissions without opening a Compass session.
                  {!microsoft && ' Use your existing password to sign in.'}
                </p>
              )}
              <a href={`/auth/microsoft?check=1&next=${encodeURIComponent(next)}`}
                 className="mt-3 flex items-center justify-center gap-2 rounded-lg border border-stone-300 px-3 py-2 text-sm font-bold text-stone-950 hover:bg-stone-100">
                {result ? 'Check another Microsoft 365 account' : 'Check Microsoft 365 access'} <ArrowRight size={16} />
              </a>
            </div>
          ) : preview && !microsoft ? (
            <p role="status" className="mt-6 rounded-xl border border-stone-200 bg-white p-4 text-sm leading-6 text-stone-600">
              <strong className="block text-stone-950">Microsoft 365 setup pending</strong>
              Use your existing Compass password until Microsoft sign-in is ready.
            </p>
          ) : null}
          {!linkEmail && (microsoft || ssoEnabled) ? (
            <div className="mt-8 space-y-4">
              {microsoft ? <>
              <a href={`/auth/microsoft?next=${encodeURIComponent(next)}`} className="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-950 px-4 py-3.5 text-sm font-black text-white shadow-sm hover:bg-red-600">
                Sign in with Microsoft 365 <ArrowRight size={17} />
              </a>
              <p className="text-center text-xs leading-5 text-stone-500">Use your authorised work account.</p>
              </> : <p role="alert" className="text-sm font-bold text-red-700">Microsoft 365 sign-in is unavailable. Contact your administrator.</p>}
              <button type="button" aria-expanded={showMasterLogin} aria-controls="password-login" onClick={() => setShowMasterLogin(!showMasterLogin)} className="w-full text-center text-xs font-bold text-stone-600 underline underline-offset-4">
                {showMasterLogin ? 'Hide password sign-in' : ssoEnabled ? 'Emergency password sign-in' : 'Use Compass password'}
              </button>
            </div>
          ) : null}

          {linkEmail || (!microsoft && !ssoEnabled) || showMasterLogin ? <>
          {ssoEnabled ? <p className="mt-6 text-sm text-stone-600">Emergency access using the master account’s email and password.</p> : null}
          <form id="password-login" onSubmit={handleLogin} className="mt-8 space-y-5">
            <label className="block">
              <span className="text-xs font-black text-stone-700">Email address</span>
              <input
                type="email"
                value={linkEmail ?? email}
                readOnly={Boolean(linkEmail)}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="email"
                placeholder="you@fixingit.co.uk"
                className="form-input mt-2 py-3"
              />
            </label>

            <label className="block">
              <span className="text-xs font-black text-stone-700">{linkEmail ? 'Existing Compass password' : 'Password'}</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                autoComplete="current-password"
                placeholder="Enter your password"
                className="form-input mt-2 py-3"
              />
            </label>

            <button
              type="submit"
              disabled={isSigningIn}
              className="group flex w-full items-center justify-center gap-2 rounded-xl bg-stone-950 px-4 py-3.5 text-sm font-black text-white shadow-[0_12px_30px_rgba(16,19,18,0.15)] transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSigningIn ? 'Signing in…' : linkEmail ? 'Connect and sign in' : ssoEnabled ? 'Sign in as master account' : 'Enter Compass'}
              {!isSigningIn ? <ArrowRight size={17} className="transition group-hover:translate-x-0.5" /> : null}
            </button>
          </form>
          {linkEmail && <a href="/login" className="mt-4 block text-center text-sm font-bold text-stone-600 underline">Cancel and return to sign-in</a>}
          </> : null}
          {canCheck && microsoft && !linkEmail && !result &&
            <a href={`/auth/microsoft?check=1&next=${encodeURIComponent(next)}`} className="mt-5 block text-center text-xs text-stone-500 underline underline-offset-4">Check Microsoft 365 access</a>}

          <p className="mt-7 text-center text-xs leading-5 text-stone-400">
            Authorised Fixing IT team members only.
          </p>
        </div>
      </section>
    </main>
  )
}

function LoginLoading() {
  return (
    <main className="grid min-h-screen place-items-center bg-stone-950 text-white">
      <div className="flex items-center gap-3 text-sm font-bold text-stone-400">
        <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
        Preparing your workspace…
      </div>
    </main>
  )
}
