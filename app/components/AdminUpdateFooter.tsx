import Link from 'next/link'
import { cookies } from 'next/headers'
import { History } from 'lucide-react'
import { getAuthConfig } from '@/lib/authConfig'
import { readWorkspaceSession, sessionCookie } from '@/lib/entra'

export default async function AdminUpdateFooter() {
  const session = await readWorkspaceSession(getAuthConfig(), (await cookies()).get(sessionCookie)?.value)
  if (session?.administrator !== true) return null

  return (
    <footer className="mt-auto border-t border-stone-200 bg-white px-5 py-4 text-sm text-stone-600 print:hidden">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
        <span>Fixing IT Compass</span>
        <Link href="/admin/updates" prefetch={false} className="inline-flex items-center gap-2 rounded font-bold text-red-700 underline-offset-4 hover:underline">
          <History size={16} aria-hidden /> Update log
        </Link>
      </div>
    </footer>
  )
}
