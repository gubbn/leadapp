import { useState } from 'react'
import { Check, ClipboardCopy, Plus, RefreshCw, Sparkles } from 'lucide-react'
import { agentCatalogue, instructions, money, newLine, proposalFrom, type Product, type Proposal, type Line } from '@/lib/quoteBuilder'
import type { SupplierResult } from '@/lib/quoteSuppliers'

export const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-bold text-stone-800 shadow-sm hover:border-stone-400 disabled:opacity-50'
export const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50'
export const label = 'grid min-w-0 content-start gap-1.5 text-xs font-bold text-stone-600'
export const field = 'w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm font-medium text-stone-900'

async function request(body: object) {
  const response = await fetch('/api/quotes/builder', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Request failed. Please retry.')
  return data
}

export function Suggest({ products, agent, add }: {
  products: Product[]; agent: string; add: (lines: Line[]) => void
}) {
  const [brief, setBrief] = useState('')
  const [raw, setRaw] = useState('')
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const catalogue = agentCatalogue(products)

  async function review(paste: boolean) {
    setBusy(true)
    setProposal(null)
    setMessage('')
    try {
      const data = paste ? JSON.parse(raw.trim().replace(/^```(?:json)?|```$/gi, '')) : await request({ action: 'suggest', brief })
      setProposal(proposalFrom(data, products))
    } catch (e) {
      setMessage(e instanceof SyntaxError ? 'Paste the JSON response from your agent.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="grid gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
    <h3 className="flex items-center gap-2 font-bold"><Sparkles size={17} /> Draft with AI</h3>
    <p className="text-sm text-stone-600">Only your brief and {catalogue.length} approved product names, IDs and terms go to the agent. Leave customer details out of the brief. Compass calculates the prices.</p>
    <textarea aria-label="Quote requirements" className={field} rows={3} maxLength={3000} value={brief} disabled={busy}
      onChange={e => { setBrief(e.target.value); setProposal(null); setMessage('') }}
      placeholder="For example, 8 Microsoft 365 Business Premium licences with Teams and onboarding for 8 users." />
    <div className="flex flex-wrap items-center gap-2">
      {agent && <button className={primary} disabled={busy || !brief.trim() || !catalogue.length} onClick={() => review(false)}>
        {busy ? 'Preparing…' : 'Suggest with ' + agent}</button>}
      <button className={secondary} disabled={!brief.trim() || !catalogue.length} onClick={async () => {
        try {
          await navigator.clipboard.writeText(instructions + '\n' + JSON.stringify({ brief, catalogue }))
          setMessage('Brief and catalogue copied. Paste them into your agent, then paste its JSON below.')
        } catch { setMessage('Allow clipboard access and try again.') }
      }}><ClipboardCopy size={15} /> Copy brief for another agent</button>
    </div>
    <details open={!agent}>
      <summary className="text-sm font-bold">Paste agent response</summary>
      <textarea aria-label="Agent response" className={field + ' my-2 font-mono'} rows={3} maxLength={20000} value={raw}
        onChange={e => { setRaw(e.target.value); setProposal(null) }} />
      <button className={secondary} disabled={busy || !raw.trim()} onClick={() => review(true)}>Review suggestions</button>
    </details>
    {message && <p role="status" className="text-sm">{message}</p>}
    {proposal && <div className="grid gap-2 rounded-xl bg-white p-4 text-sm">
      {proposal.items.map(item => {
        const product = products.find(p => p.id === item.productId)!
        return <p key={item.productId}>{item.quantity} × {product.name} · {money(product.sell!)} each {product.term > 1 ? 'per month' : 'once'}</p>
      })}
      {proposal.unmatched.map((question, i) => <p key={i} className="text-amber-800">Check • {question}</p>)}
      {!!proposal.items.length && <button className={primary} onClick={() => {
        add(proposal.items.map(item => newLine(products.find(p => p.id === item.productId), item.quantity)))
        setProposal(proposal.unmatched.length ? { items: [], unmatched: proposal.unmatched } : null)
      }}><Plus size={15} /> Add suggested lines</button>}
    </div>}
  </div>
}

export type Sources = { pax: boolean; gateways: string[]; warning: string }

export function Compare({ line, update, sources, product }: {
  line: Line; update: (changes: Partial<Line>) => void; sources: Sources; product?: Product
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<{ results: SupplierResult[]; checked: string } | null>(null)
  const pax = product?.paxId && sources.pax
  const available = pax || (sources.gateways.length && line.sku.trim())
  async function compare() {
    setBusy(true)
    setResult(null)
    setMessage('')
    try {
      setResult(await request({ action: 'compare', sku: line.sku, productId: line.productId, quantity: line.quantity, term: line.term }))
    } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
  }
  return <div className="grid gap-2 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <button className={secondary} disabled={busy || !available} onClick={compare}><RefreshCw size={14} /> {busy ? 'Checking…' : 'Compare suppliers'}</button>
      <span className="text-xs text-stone-600">{pax ? 'Pax8 linked' : product?.paxId ? 'Pax8 mapped · credentials required' : ''}
        {sources.gateways.length ? ' · Enter SKU for ' + sources.gateways.join(', ') : !product?.paxId ? 'No matching API configured. Enter a cost manually.' : ''}</span>
    </div>
    {sources.warning && <p className="text-amber-800">{sources.warning}</p>}
    {message && <p role="alert" className="text-red-700">{message}</p>}
    {result && <div className="grid gap-2 rounded-lg border border-stone-200 bg-white p-3">
      <p className="text-xs text-stone-500">Checked {new Date(result.checked).toLocaleString('en-GB')} · unit costs ex VAT</p>
      {result.results.map(({ name, warning, rates }, i) => <div key={i} className="grid gap-2">
        {warning && <p>{name} · {warning}</p>}
        {rates.map((rate, j) => <div className="flex flex-wrap items-center justify-between gap-2" key={j}>
          <p>{name} · {rate.detail} {rate.stock} · <strong>{money(rate.cost)}</strong>
            {line.cost !== null && <span> ({money(Number((rate.cost - line.cost).toFixed(6)))} difference)</span>}</p>
          <button className={secondary} onClick={() => {
            update({ supplier: name, cost: rate.cost, stock: rate.stock, checked: result.checked.slice(0, 10) })
            setResult(null)
          }}><Check size={15} /> Use cost{line.pricing === 'uplift' ? ' & reprice' : ''}</button>
        </div>)}
      </div>)}
    </div>}
  </div>
}
