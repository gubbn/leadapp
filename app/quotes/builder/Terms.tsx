import { useEffect, useRef, useState } from 'react'
import { FileText, Pencil, Plus, RefreshCw, X } from 'lucide-react'
import { termsFields, termsSnapshot, type QuoteTerms } from '@/lib/quoteBuilder'
import { field, label, primary, secondary } from './Assist'

type Library = { variants: QuoteTerms[]; canManage: boolean }
const url = '/api/quotes/terms'

export default function Terms({ value, choose }: {
  value?: QuoteTerms; choose: (variant?: QuoteTerms) => void
}) {
  const [library, setLibrary] = useState<Library>()
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState('')
  const [editor, setEditor] = useState<QuoteTerms | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const selected = termsSnapshot(value)
  const variants = library?.variants ?? []
  const current = variants.find(v => v.id === selected?.id)
  const savedVersion = !!selected && (current?.revision !== selected.revision ||
    current.body !== selected.body || current.name !== selected.name)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
        const data = await response.json()
        if (!response.ok) throw Error(data.error)
        if (!controller.signal.aborted) setLibrary(data)
      } catch {
        if (!controller.signal.aborted) setError('Could not load the shared variants. Check your connection and try again.')
      }
    }
    void load()
    return () => controller.abort()
  }, [refresh])

  function reload() {
    setError('')
    setNotice('')
    setLibrary(undefined)
    setRefresh(n => n + 1)
  }

  return <section className="grid min-w-0 gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-bold"><FileText size={19} /> Terms and conditions</h2>
      {library?.canManage && <button type="button" className={secondary} onClick={() => setEditor('new')}>
        <Plus size={15} /> Add variant
      </button>}
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <label className={label + ' flex-1 basis-52'}>Terms variant · Required to print or record
        <select className={field} required disabled={!library || !variants.length}
          value={savedVersion ? 'saved' : selected?.id ?? ''}
          onChange={e => {
            choose(termsSnapshot(variants.find(v => v.id === e.target.value)))
            setNotice('')
          }}>
          <option value="">{library || error ? 'Choose a variant' : 'Loading variants…'}</option>
          {savedVersion && <option value="saved">{selected.name} · Saved wording</option>}
          {variants.map(v => <option key={v.id} value={v.id}>{v.name}{savedVersion && v.id === selected.id ? ' · Latest' : ''}</option>)}
        </select>
      </label>
      {library?.canManage && current && !savedVersion && <button className={secondary} type="button" onClick={() => setEditor(current)}>
        <Pencil size={15} /> Edit variant
      </button>}
      <button type="button" className={secondary} disabled={!library && !error} aria-label="Refresh variants" title="Refresh variants" onClick={reload}>
        <RefreshCw size={17} />
      </button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && selected && <p role="status" className="text-sm font-bold text-emerald-800">{notice}</p>}
    {library && !variants.length && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
      {library.canManage ? 'Add your first variant to share it with the team.' : 'Ask a Compass administrator to add the first terms variant.'} You can still save a draft.
    </p>}
    {library && savedVersion && <p className="text-sm text-amber-800">
      This quote keeps the wording saved with it. Choose a current variant to replace it.
    </p>}
    {selected && <details className="rounded-xl border border-stone-200 bg-stone-50 text-sm">
      <summary className="cursor-pointer px-4 py-3 font-bold">Review wording</summary>
      <p className="max-h-64 overflow-y-auto px-4 pb-4 leading-6 whitespace-pre-wrap wrap-anywhere">{selected.body}</p>
    </details>}
    {editor && <TermsEditor initial={editor === 'new' ? undefined : editor} close={() => setEditor(null)}
      saved={variant => {
        setLibrary({ canManage: true, variants: [...variants.filter(v => v.id !== variant.id), variant]
          .sort((a, b) => a.name.localeCompare(b.name)) })
        choose(termsSnapshot(variant))
        setNotice(variant.name + ' saved for the team and selected on this quote.')
        setEditor(null)
      }} />}
  </section>
}

function TermsEditor({ initial, close, saved }: {
  initial?: QuoteTerms; close: () => void; saved: (variant: QuoteTerms) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(initial?.name ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = name !== (initial?.name ?? '') || body !== (initial?.body ?? '')
  const fields = body.length > 50000 ? null : termsFields(name, body)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  function dismiss() {
    if (!busy && (!changed || window.confirm('Discard unsaved changes to these terms?'))) close()
  }

  async function submit() {
    if (!fields || busy || !changed) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(url, {
        method: initial ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...initial, ...fields }),
      })
      const data = await response.json()
      if (!response.ok) { setError(data.error || 'Could not save this variant.'); return }
      saved(data.variant)
    } catch {
      setError('Could not confirm the save. Refresh the variants before retrying.')
    } finally { setBusy(false) }
  }

  return <dialog ref={dialog} aria-labelledby="terms-title" onCancel={e => { e.preventDefault(); dismiss() }}
    className="m-auto max-h-[92dvh] w-[min(42rem,95vw)] overflow-y-auto rounded-2xl bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/45 print:hidden">
    <div className="flex items-center justify-between gap-3 border-b border-stone-200 p-5">
      <h2 id="terms-title" className="text-xl font-black">{initial ? 'Edit terms variant' : 'Add terms variant'}</h2>
      <button type="button" aria-label="Close terms editor" disabled={busy} onClick={dismiss}><X size={20} /></button>
    </div>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 p-5">
      <label className={label}>Variant name · Internal only
        <input className={field} required maxLength={100} placeholder="e.g. Hardware sales" value={name} onChange={e => setName(e.target.value)} />
      </label>
      <label className={label}>Wording to print below the quote
        <textarea className={field + ' leading-6'} required rows={10}
          placeholder="Paste your approved terms and conditions here." value={body} onChange={e => setBody(e.target.value)} />
        <span className="text-right font-normal">{body.length.toLocaleString('en-GB')} / 50,000</span>
        {body.length > 50000 && <span className="text-red-700" role="alert">Shorten the wording to 50,000 characters before saving.</span>}
      </label>
      <p className="text-sm text-stone-600">This variant is shared with everyone who builds quotes. Existing drafts and issued quotes keep their saved wording.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={secondary} onClick={dismiss}>Cancel</button>
        <button type="button" className={primary} disabled={!fields || !changed} onClick={submit}>{busy ? 'Saving…' : 'Save and select'}</button>
      </div>
    </fieldset>
  </dialog>
}
