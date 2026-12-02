'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { isThemePreference, readAccountTheme, type ThemePreference } from '@/lib/userSettings'

type AccountTheme = { userId: string; theme: ThemePreference }
const ThemeContext = createContext<(userId: string, theme: ThemePreference) => void>(() => {})

export function useWorkspaceTheme() {
  return useContext(ThemeContext)
}

export default function WorkspaceTheme({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null)
  const [preference, setPreference] = useState<AccountTheme | null>(null)
  const theme = preference?.userId === userId ? preference?.theme ?? 'light' : 'light'

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'INITIAL_SESSION' && event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'USER_UPDATED') return
      const user = session?.user
      setUserId(user?.id ?? null)
      if (!user) {
        setPreference(null)
        return
      }
      const savedTheme = readAccountTheme(user.user_metadata)
      setPreference((current) => {
        if (current?.userId === user.id && event !== 'USER_UPDATED') return current
        return savedTheme ? { userId: user.id, theme: savedTheme } : null
      })
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!userId || preference?.userId === userId) return
    const controller = new AbortController()
    const accountId = userId
    async function loadTheme() {
      const { data } = await supabase.from('compass_user_settings').select('theme').eq('user_id', accountId)
        .abortSignal(controller.signal).maybeSingle()
      if (controller.signal.aborted) return
      const theme = isThemePreference(data?.theme) ? data.theme : 'light'
      setPreference((current) => current?.userId === accountId ? current : { userId: accountId, theme })
    }
    void loadTheme()
    return () => controller.abort()
  }, [userId, preference?.userId])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    function apply() {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
    }
    apply()
    if (theme === 'system') {
      media.addEventListener('change', apply)
      return () => media.removeEventListener('change', apply)
    }
  }, [theme])

  const updateTheme = useCallback((id: string, value: ThemePreference) => {
    setUserId((current) => current ?? id)
    setPreference((current) => current?.userId === id && current.theme === value ? current : { userId: id, theme: value })
  }, [])

  return <ThemeContext.Provider value={updateTheme}>{children}</ThemeContext.Provider>
}
