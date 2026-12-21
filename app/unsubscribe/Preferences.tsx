'use client'

import Image from 'next/image'
import { useState } from 'react'
import { CheckCircle2, Mail, RotateCcw } from 'lucide-react'
import MarketingPreference, { campaignFooter } from '@/app/campaigns/MarketingPreference'

const people = [
  { name: 'Alex Morgan', company: 'Custard', email: 'alex@custard.example' },
  { name: 'Sam Ellis', company: 'Custard', email: 'sam@custard.example' },
  { name: 'Taylor Reed', company: 'Oak Studio', email: 'taylor@oak.example' },
]

export default function LocalTest() {
  const [blocked, setBlocked] = useState<string[]>([])
  const [reset, setReset] = useState(0)
  return <main className="min-h-screen bg-stone-100 px-4 py-8 text-stone-950">
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <Image src="/icon.svg" alt="" width={44} height={44} unoptimized />
        <h1 className="text-2xl font-black tracking-tight">Campaign opt-outs</h1>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">Local test</span>
      </header>
      <section className="rounded-2xl border border-stone-200 bg-white p-6">
        <h2 className="flex items-center gap-2 font-bold"><Mail size={18} className="text-red-600" /> What the recipient sees</h2>
        <p className="mt-4 border-l-2 border-stone-300 pl-4 text-sm leading-6 text-stone-600">{campaignFooter}</p>
        <p className="mt-4 text-sm font-semibold">Sample reply from Alex Morgan</p>
        <p className="mt-1 text-sm text-stone-600">UNSUBSCRIBE</p>
      </section>
      <section key={reset} className="rounded-2xl border border-stone-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black tracking-tight">Ben’s view in Compass</h2>
          <button className="flex items-center gap-2 text-sm font-bold text-red-700" onClick={() => { setBlocked([]); setReset(reset + 1) }}>
            <RotateCcw size={15} /> Reset test
          </button>
        </div>
        <p className="mb-3 mt-1 text-sm text-stone-600">Find the sender and record their request.</p>
        {people.map(p => <div key={p.email} className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 py-4">
          <div className="text-sm"><strong>{p.name}</strong> · {p.company}<p className="text-stone-500">{p.email}</p></div>
          <MarketingPreference email={p.email} optedOut={blocked.includes(p.email)} save={async () => {
            setBlocked(current => [...current, p.email])
            return ''
          }} />
        </div>)}
        <div role="status" className="mt-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950">
          <strong className="flex items-center gap-2"><CheckCircle2 size={17} /> Next campaign · {people.length - blocked.length} of 3 eligible</strong>
          <p className="mt-1">{people.filter(p => !blocked.includes(p.email)).map(p => p.name).join(', ') || 'No eligible recipients'}</p>
        </div>
      </section>
      <p className="text-center text-xs text-stone-500">Sample contacts only. This test sends no emails and saves no customer data.</p>
    </div>
  </main>
}
