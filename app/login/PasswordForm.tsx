'use client'

import { useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { safeNextPath } from '@/lib/authPolicy'

type Props = { linkEmail: string | null; next: string; collapsible: boolean }

export default function PasswordForm({ linkEmail, next, collapsible }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [showPassword, setShowPassword] = useState(!collapsible)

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
    <>
      {collapsible && (
        <button type="button" aria-expanded={showPassword} aria-controls="password-login"
          onClick={() => setShowPassword(!showPassword)}
          className="mt-4 w-full text-center text-xs font-bold text-stone-600 underline underline-offset-4">
          {showPassword ? 'Hide password sign-in' : 'Use Compass password'}
        </button>
      )}
      {showPassword && (
        <form id="password-login" onSubmit={handleLogin} className="mt-8 space-y-5">
          {errorMessage && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700">
              <LockKeyhole size={17} className="mt-0.5 shrink-0" />
              {errorMessage}
            </p>
          )}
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
            {isSigningIn ? 'Signing in…' : linkEmail ? 'Connect and sign in' : 'Enter Compass'}
            {!isSigningIn ? <ArrowRight size={17} className="transition group-hover:translate-x-0.5" /> : null}
          </button>
        </form>
      )}
      {linkEmail && <a href="/login" className="mt-4 block text-center text-sm font-bold text-stone-600 underline">Cancel and return to sign-in</a>}
    </>
  )
}
