'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CheckCircle2 } from 'lucide-react'
import { reviewWonQuote } from '@/app/onboarding/actions'
import { wonRevenueNotice } from '@/app/customers/revenueActions'

type Review = Awaited<ReturnType<typeof reviewWonQuote>>

export default function WonQuoteDialog({ quoteId, close }: { quoteId: string; close: () => void }) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [review, setReview] = useState<Review>()
  const [revenue, setRevenue] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const failure = 'Could not load onboarding. Try again from the won quote.'

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    let current = true
    reviewWonQuote(quoteId).then(data => {
      if (current) setReview(data)
    }).catch(() => { if (current) setReview({ error: failure }) })
    wonRevenueNotice(quoteId).then(message => {
      if (current) setRevenue(message)
    }).catch(() => {})
    return () => { current = false; element.close() }
  }, [quoteId])

  async function proceed() {
    if (busy || !review?.id) return
    setBusy(true)
    try {
      const result = review.needsCustomer ? await reviewWonQuote(quoteId, review.id) : review
      if (result.id) router.push('/onboarding?company=' + encodeURIComponent(result.id))
      else setReview(result)
    } catch { setReview({ error: failure }) }
    finally { setBusy(false) }
  }

  const started = review?.status === 'active'
  const complete = review?.status === 'complete'
  return <dialog ref={dialog} aria-labelledby="won-title" onCancel={e => { e.preventDefault(); if (!busy) close() }}
    className="m-auto w-[min(29rem,92vw)] rounded-2xl bg-white p-6 text-stone-900 shadow-xl backdrop:bg-black/40">
    <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-emerald-700">
      <CheckCircle2 size={18} /> Quote won
    </div>
    <h2 id="won-title" className="mt-3 wrap-anywhere text-xl font-black">
      {review?.name ? (started || complete ? review.name : 'Start onboarding for ' + review.name + '?') : 'Customer onboarding'}
    </h2>
    <p role="status" className="mt-2 text-sm leading-6 text-stone-600">
      {!review ? 'Checking onboarding progress…' : review.error ? review.error
        : complete ? 'Onboarding is already complete for this customer.'
        : started ? 'Onboarding is underway. You can open the shared checklist.'
        : (review.needsCustomer ? 'Continuing will mark this company as a customer. ' : '') +
          'Review the welcome email and engineering checklist before sending anything.'}
    </p>
    {revenue && <div className="mt-4 rounded-xl bg-stone-50 p-3 text-sm">
      <p role="status">{revenue}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-bold text-red-700">
        <Link className="hover:underline" href={'/quotes/' + quoteId + '#products'} onClick={close}>Quote products →</Link>
        <Link className="hover:underline" href={'/customers?quote=' + quoteId + '&company=' + (review?.id ?? '') + '#revenue'}>View revenue →</Link>
      </div>
    </div>}
    <div className="mt-5 flex flex-wrap justify-end gap-3 text-sm font-bold">
      <button type="button" disabled={busy} className="px-3 py-2" onClick={close}>
        {review?.status === 'new' ? 'Do this later' : 'Close'}
      </button>
      {review?.id && <button type="button" disabled={busy} onClick={proceed}
        className="rounded-xl bg-red-600 px-4 py-2.5 text-white hover:bg-red-700 disabled:opacity-50">
        {busy ? 'Opening…' : complete ? 'View onboarding' : started ? 'Open checklist' : 'Start onboarding'}
      </button>}
    </div>
  </dialog>
}
