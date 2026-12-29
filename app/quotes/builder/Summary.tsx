import Image from 'next/image'
import { Eye, Printer } from 'lucide-react'
import { calculate, money, readyToIssue, type CustomerCopy } from '@/lib/quoteBuilder'
import { primary, secondary } from './Assist'
import { addBusinessDays, formatProfitMargin } from '@/lib/quoteActions'
import { ProfitField } from '../ProfitEditor'

const billing = (term: number) => term === 1 ? 'One-off' : 'Monthly · ' + term + ' months'
const periods = ['One-off', 'Monthly', 'First bill']
const amount = (pence: number) => money(pence / 100)

export function trackerNotes(copy: CustomerCopy) {
  return [
    ...copy.lines.map(item => `${item.quantity} × ${item.name} at ${money(item.price)} · ${billing(item.term)} · ${amount(item.net)} ex VAT${item.note ? '\n' + item.note : ''}`),
    '', 'VAT ' + copy.vat + '%',
    ...copy.summary.map((s, i) => `${periods[i]} · ${amount(s.net)} + ${amount(s.tax)} VAT = ${amount(s.gross)}`),
    ...(copy.message ? ['', copy.message] : []),
    ...(copy.terms ? ['', 'Terms and conditions', copy.terms] : []),
  ].join('\n').trim()
}

export function Summary({ totals, preview, checks, internal, forecast }: {
  totals: ReturnType<typeof calculate>; preview: () => void; checks: number; internal: boolean
  forecast?: { value: string; manual: boolean; change: (value?: string) => void }
}) {
  const invalid = !!totals.errors.length
  return <aside className="grid min-w-0 gap-4 self-start lg:sticky lg:top-24">
    <section className="rounded-2xl bg-[#1c211f] p-5 text-white shadow-sm">
      <h2 className="text-sm font-semibold text-[#ced4d1]">First bill including VAT</h2>
      <p className="mt-1 wrap-anywhere text-4xl font-black tracking-tight tabular-nums">{invalid ? '—' : amount(totals.first.gross)}</p>
      <div className="my-5 space-y-2 border-y border-white/15 py-4 text-sm">
        {['One-off ex VAT', 'Monthly ex VAT', 'First bill VAT'].map((t, i) => <p key={t} className="flex justify-between gap-2">
          {t}<strong className="tabular-nums">{invalid ? '—' : amount([totals.once.net, totals.monthly.net, totals.first.tax][i])}</strong>
        </p>)}
      </div>
      {!invalid && <p className="mb-4 text-sm text-[#ced4d1]">Then {amount(totals.monthly.gross)} per month incl VAT</p>}
      {invalid && <ul className="mb-4 grid gap-1 text-sm text-[#ffb7a7]">{totals.errors.map(e => <li key={e}>{e}</li>)}</ul>}
      <button className={primary + ' w-full'} disabled={invalid} onClick={preview}><Eye size={16} /> Customer preview</button>
    </section>
    {forecast && <section className="grid gap-2 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <ProfitField value={forecast.value} change={forecast.change} sales={invalid ? 0 : totals.first.net / 100} />
      <p className="text-xs leading-5 text-stone-600">
        {forecast.manual ? 'Manual forecast.' : totals.first.profit === null ? 'Missing costs. Enter a forecast if known.' : 'Based on first-bill profit excluding VAT.'}
        {' '}Admin only. Saved when issued.
      </p>
      {forecast.manual && <button type="button" onClick={() => forecast.change()} className="justify-self-start text-xs font-bold text-red-700 hover:underline">
        Use calculated profit
      </button>}
    </section>}
    {checks > 0 && <p className="rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-sm text-amber-900">
      {checks} {checks === 1 ? 'price needs' : 'prices need'} checking. The last check is missing or over 90 days old.
    </p>}
    {internal && <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <h2 className="font-bold">Profit by billing period</h2>
      <table className="mt-3 w-full text-right text-sm tabular-nums">
        <thead className="text-xs text-stone-500"><tr><th className="text-left">Ex VAT</th><th>Sales</th><th>Profit / margin</th></tr></thead>
        <tbody>{[totals.once, totals.monthly, totals.year, totals.threeYears].map((t, i) => <tr key={i} className="border-b border-stone-100">
          <td className="py-3 text-left">{['One-off', 'Monthly', 'Year 1', '36 months'][i]}</td>
          <td>{invalid ? '—' : amount(t.net)}</td>
          <td className={t.profit !== null && t.profit < 0 ? 'text-red-700' : 'font-semibold'}>
            {invalid || t.profit === null ? '—' : amount(t.profit)}
            <span className="block text-xs font-medium">{invalid ? '—' : formatProfitMargin(t.profit, t.net)}</span>
          </td>
        </tr>)}</tbody>
      </table>
      <p className="mt-3 text-xs leading-5 text-stone-500">These figures use item costs and exclude any manual forecast. Projections assume renewals at the same rates and count one-off charges once.</p>
    </section>}
  </aside>
}

export function Preview({ copy, company, contact, back, record, busy, error, checks }: {
  copy: CustomerCopy; company: string; contact: string; back: () => void; record: () => void
  busy: boolean; error: string; checks: number
}) {
  const ready = readyToIssue(copy, company, contact)
  const missing = [
    !copy.terms && 'choose a terms variant',
    !(company.trim() && contact.trim() && copy.reference && copy.date) && 'complete the company, contact, quote number and date',
  ].filter(Boolean)
  return <main className="quote-preview mx-auto w-full max-w-4xl px-4 py-8 print:max-w-none print:p-0">
    <div className="mb-4 flex flex-wrap justify-between gap-3 print:hidden">
      <button className={secondary} disabled={busy} onClick={back}>← Edit quote</button>
      <button className={primary} disabled={!ready} onClick={() => window.print()}><Printer size={16} /> Print / Save PDF</button>
    </div>
    {!ready && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800" role="status">
      Before printing or recording, {missing.join(' and ')}.
    </p>}
    <article className={'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-10 print:border-none print:p-0 print:shadow-none' + (ready ? '' : ' print:hidden')}>
      <header className="flex break-inside-avoid items-center justify-between gap-4 border-b-2 border-red-600 pb-5">
        <div className="quote-logo shrink-0 overflow-hidden rounded-xl bg-[#1c211f]">
          <Image src="/fixing-it-white.png" alt="Fixing IT" width={1112} height={1017} unoptimized loading="eager"
            className="-m-3 h-auto w-32 max-w-none sm:w-40" />
        </div>
        <div className="min-w-0 text-right wrap-anywhere">
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Quotation</h1>
          <p className="mt-1 font-bold">{copy.reference || 'Draft'}</p><p>{copy.date.split('-').reverse().join('/')}</p>
        </div>
      </header>
      <div className="my-6"><h2 className="text-xl font-bold">{company}</h2><p>{contact}</p></div>
      <table className="w-full text-right text-xs tabular-nums sm:text-sm">
        <thead><tr className="border-b border-stone-300"><th className="pb-2 text-left">Description</th><th>Qty</th><th>Unit</th><th>Ex VAT</th></tr></thead>
        <tbody>{copy.lines.map((item, i) => <tr key={i} className="break-inside-avoid border-b border-stone-200">
          <td className="max-w-60 py-3 pr-2 text-left wrap-anywhere"><strong>{item.name}</strong>
            <p>{billing(item.term)}</p>{item.note && <p className="mt-1">{item.note}</p>}</td>
          <td>{item.quantity}</td><td className="px-2">{money(item.price)}</td><td>{amount(item.net)}</td>
        </tr>)}</tbody>
      </table>
      <table className="mt-8 w-full break-inside-avoid text-right text-xs tabular-nums sm:text-sm">
        <thead><tr><th></th><th>Ex VAT</th><th>VAT {copy.vat}%</th><th>Incl VAT</th></tr></thead>
        <tbody>{copy.summary.map((row, i) => <tr key={i} className={i === 2 ? 'border-t-2 border-stone-300 font-bold' : ''}>
          <td className="py-2 text-left">{periods[i]}</td><td>{amount(row.net)}</td><td>{amount(row.tax)}</td><td>{amount(row.gross)}</td>
        </tr>)}</tbody>
      </table>
      {copy.message && <p className="mt-6 text-sm whitespace-pre-wrap wrap-anywhere">{copy.message}</p>}
      {copy.terms && <section className="mt-8 border-t border-stone-300 pt-4">
        <h2 className="mb-2 break-after-avoid text-sm font-bold">Terms and conditions</h2>
        <p className="text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere [orphans:3] [widows:3]">{copy.terms}</p>
      </section>}
    </article>
    {(ready || error) && <section className="mt-5 grid gap-3 rounded-xl border border-stone-200 bg-white p-5 text-sm print:hidden">
      {ready && <>
        <p>Recording creates an issued quote in Compass with a follow-up on {addBusinessDays(copy.date, 5)}. It doesn’t send an email.</p>
        {checks > 0 && <p className="text-amber-800">Review {checks} unchecked {checks === 1 ? 'price' : 'prices'} before issuing.</p>}
        <button className={primary} disabled={busy} onClick={record}>{busy ? 'Recording…' : 'Record as issued'}</button>
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>}
  </main>
}
