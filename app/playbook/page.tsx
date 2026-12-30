import { Suspense } from 'react'
import AppHeader from '@/app/components/AppHeader'
import PlaybookWorkspace from '@/app/playbook/PlaybookWorkspace'

export default function PlaybookPage() {
  return (
    <main className="min-h-screen bg-stone-100 text-stone-900">
      <AppHeader />
      <Suspense fallback={<p className="p-8 text-sm font-bold">Loading strategy…</p>}>
        <PlaybookWorkspace />
      </Suspense>
    </main>
  )
}
