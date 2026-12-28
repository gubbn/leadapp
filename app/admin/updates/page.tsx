import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, History } from 'lucide-react'
import { getSettingsAccount } from '@/lib/userSettingsServer'
import { updates } from '@/lib/platform-updates'

export const metadata = { title: 'Compass update log', robots: { index: false, follow: false } }

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

export default async function AdminUpdates() {
  const account = await getSettingsAccount()
  if (account?.direct?.administrator !== true) notFound()

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-9 sm:py-14">
      <Link className="inline-flex items-center gap-2 rounded text-sm font-bold text-red-700 hover:underline" href="/">
        <ArrowLeft size={16} aria-hidden /> Back to Compass
      </Link>
      <header className="my-8 flex items-center gap-4">
        <span className="rounded-2xl bg-red-100 p-3 text-red-700"><History size={24} aria-hidden /></span>
        <div>
          <p className="text-xs font-bold tracking-wider text-red-700 uppercase">Fixing IT Compass</p>
          <h1 className="text-3xl font-bold tracking-tight text-stone-900">Update log</h1>
        </div>
      </header>
      <ol className="divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
        {updates.map(entry => (
          <li key={entry.date + entry.title} className="grid items-baseline gap-2 p-5 sm:grid-cols-[10rem_1fr] sm:gap-6 sm:p-7">
            <time className="text-sm text-stone-600 tabular-nums" dateTime={entry.date}>{dateFormat.format(new Date(entry.date))}</time>
            <article>
              <span className="text-xs font-bold text-red-700">{entry.type}</span>
              <h2 className="mt-1 text-lg font-bold text-stone-900">{entry.title}</h2>
              <p className="mt-1.5 text-sm leading-6 text-stone-700">{entry.description}</p>
            </article>
          </li>
        ))}
      </ol>
    </main>
  )
}
