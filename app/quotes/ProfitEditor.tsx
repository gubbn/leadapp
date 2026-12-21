'use client'

import { useRef, useState, type FormEvent } from 'react'
import { Pencil } from 'lucide-react'
import { formatCurrency } from '@/lib/crm'
import { saveProfit } from './quoteRegister'

export function ProfitField({ value, change }: { value?: string; change?: (value: string) => void }) {
  return <label className="grid content-start gap-1.5 text-xs font-bold text-stone-600">
    Profit forecast (£)
    <input name="profit" className="form-input" type="text" inputMode="decimal" maxLength={14}
      placeholder="Not recorded" value={value} onChange={change ? event => change(event.target.value) : undefined} />
  </label>
}

export default function ProfitEditor({ quote, amount, disabled, saved }: {
  quote: { id: string; quote_number: string }; amount?: number | null; disabled: boolean; saved: (amount: number | null) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await saveProfit(quote.id, value)
      saved(result)
      dialog.current?.close()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return <>
    <button type="button" disabled={disabled} onClick={() => {
      setValue(amount?.toFixed(2) ?? '')
      setError('')
      dialog.current?.showModal()
    }} aria-label={'Edit profit for ' + quote.quote_number}
      className="inline-flex items-center gap-1.5 whitespace-nowrap font-bold tabular-nums text-stone-800 hover:text-red-700 disabled:opacity-50">
      {amount == null ? 'Add profit' : formatCurrency(amount, 2)} <Pencil size={13} />
    </button>
    <dialog ref={dialog} aria-label="Edit profit" onCancel={event => { if (busy) event.preventDefault() }}
      className="m-auto w-[min(26rem,92vw)] rounded-2xl bg-white p-6 text-left text-stone-900 shadow-xl backdrop:bg-black/40">
      <form onSubmit={submit} className="grid gap-4 text-sm font-normal">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-red-700">Admin only</p>
          <h2 className="mt-1 wrap-anywhere text-xl font-black">Profit for {quote.quote_number}</h2>
        </div>
        <ProfitField value={value} change={setValue} />
        <p className="text-sm text-stone-600">Enter first-bill profit excluding VAT. Leave blank to remove the forecast.</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" disabled={busy} className="px-3 font-bold" onClick={() => dialog.current?.close()}>Cancel</button>
          <button disabled={busy} className="rounded-xl bg-red-600 px-4 py-2.5 font-black text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save profit'}</button>
        </div>
      </form>
    </dialog>
  </>
}
