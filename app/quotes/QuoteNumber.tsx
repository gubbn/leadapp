'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { nextQuoteNumber } from '@/lib/quoteActions'
import { supabase } from '@/lib/supabaseClient'

async function issuedNumbers(companyId: string) {
  const numbers: string[] = []
  let table = 'quote_numbers'
  for (;;) {
    const { data, error } = await supabase.from(table).select('quote_number').eq('company_id', companyId)
      .order('created_at', { ascending: false }).order('quote_number').range(numbers.length, numbers.length + 499)
    // Older installations can still suggest numbers from the current register.
    if (table === 'quote_numbers' && (error?.code === 'PGRST205' || error?.code === '42P01')) {
      table = 'quotes'
      continue
    }
    if (error) throw Error(error.message)
    numbers.push(...data.map(row => row.quote_number))
    if (data.length < 500) return numbers
  }
}

async function suggest(companyId: string) {
  const [numbers, drafts] = await Promise.all([
    issuedNumbers(companyId),
    supabase.from('quote_drafts').select('reference:content->>reference')
      .eq('content->>company', companyId).order('updated_at', { ascending: false }),
  ])
  // Private drafts can advance this user's suggestion without exposing them to colleagues.
  return nextQuoteNumber([...numbers, ...(drafts.data ?? []).map(row => row.reference || '')])
}

export default function QuoteNumber({ companyId, value, change, className }: {
  companyId: string; value: string; change: (value: string) => void; className: string
}) {
  const [retry, setRetry] = useState(0)
  const [hint, setHint] = useState('')
  const touched = useRef(false)
  const apply = useEffectEvent((number: string) => {
    if (!touched.current && (!value || retry) && number) change(number)
    setHint(number ? '' : 'Start with a code and 001, e.g. Cust001.')
  })

  useEffect(() => {
    if (!companyId) return
    let current = true
    suggest(companyId).then(number => { if (current) apply(number) })
      .catch(() => { if (current) setHint('Could not check the next number. Enter it manually or retry.') })
    return () => { current = false }
  }, [companyId, retry])

  return <div className="grid gap-1.5">
    <div className="flex items-center justify-between gap-1">
      <label htmlFor="quote-number">Quote number</label>
      {companyId && <button type="button" className="text-xs font-bold text-red-700 hover:underline"
        onClick={() => { touched.current = false; setRetry(n => n + 1) }}>Use next</button>}
    </div>
    <input id="quote-number" name="quote_number" className={className} required maxLength={100}
      value={value} disabled={!companyId} placeholder={companyId ? 'Cust001' : 'Choose a customer'}
      onChange={e => { touched.current = true; change(e.target.value) }} />
    {hint && <span className="text-xs font-normal leading-4 text-stone-600">{hint}</span>}
  </div>
}
