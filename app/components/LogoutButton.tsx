'use client'

import { useState } from 'react'
import { LogOut } from 'lucide-react'

export default function LogoutButton() {
  const [isSigningOut, setIsSigningOut] = useState(false)

  async function handleLogout() {
    setIsSigningOut(true)

    try {
      const response = await fetch('/auth/logout', { method: 'POST' })
      if (response.ok) window.location.replace('/login')
    } finally {
      setIsSigningOut(false)
    }
  }

  return (
    <button
      onClick={handleLogout}
      disabled={isSigningOut}
      className="inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-black text-stone-400 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
    >
      <LogOut size={15} />
      {isSigningOut ? 'Signing out...' : 'Logout'}
    </button>
  )
}
