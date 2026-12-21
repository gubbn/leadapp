'use client'

import { useEffect, useRef, useState } from 'react'
import { BookOpen, ExternalLink, FileText, Search, X } from 'lucide-react'
import { money } from '@/lib/quoteBuilder'
import { formatShortDate } from '@/lib/crm'
import { productBilling } from '@/lib/customerRevenue'
import { matchesProductSearch, type ProductChoice, type ProductHistory } from '@/lib/productChoices'
import { previousQuoteProducts, quotePriceList } from './productSources'

type Source = 'catalogue' | 'quotes'
const sourceOptions = [
  { value: 'catalogue', label: 'Quote price list', Icon: BookOpen },
  { value: 'quotes', label: 'Previous quotes', Icon: FileText },
] as const

export default function ProductSourcePicker({ companyId, excludeQuote, choose }: {
  companyId: string; excludeQuote?: string; choose: (product: ProductChoice) => void
}) {
  const [source, setSource] = useState<Source>()
  const [results, setResults] = useState<ProductHistory | null>()
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)

  useEffect(() => {
    if (source) input.current?.focus()
  }, [source])

  async function open(next?: Source) {
    const current = ++request.current
    setQuery('')
    setResults(undefined)
    setSource(next)
    if (!next) return
    try {
      if (next === 'catalogue') {
        const products = await quotePriceList()
        if (current === request.current) setResults(products && { products, withoutItems: [] })
      } else {
        const history = await previousQuoteProducts(companyId, excludeQuote)
        if (current === request.current) setResults(history)
      }
    } catch {
      if (current === request.current) setResults(null)
    }
  }

  function pick(product: ProductChoice) {
    choose(product)
    void open()
  }

  const history = source === 'quotes'
  const matches = results?.products.filter(item => matchesProductSearch(query, item.name, item.quote)) ?? []
  const withoutItems = results?.withoutItems.filter(quote => matchesProductSearch(query, '', quote)) ?? []
  return <div className="col-span-full min-w-0">
    <div className="flex flex-wrap items-center gap-2">
      {sourceOptions.map(({ value, label, Icon }) => <button type="button" key={value} aria-expanded={source === value}
        onClick={() => void open(source === value ? undefined : value)}
        className={'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold ' +
          (source === value ? 'border-red-300 bg-red-50 text-red-800' : 'border-stone-300 bg-white hover:border-red-400')}>
        <Icon size={15} aria-hidden /> {label}
      </button>)}
      {source && <button type="button" aria-label="Close product search" onClick={() => void open()} className="ml-auto p-1"><X size={17} /></button>}
    </div>
    {source && <div className="mt-2 rounded-xl border border-stone-200 bg-white p-2">
      <div className="relative">
        <Search size={16} aria-hidden className="absolute left-3 top-3 text-stone-400" />
        <input type="search" ref={input} className="form-input pl-9!" autoComplete="off" value={query}
          aria-label={history ? 'Search previous quote products' : 'Search the quote price list'}
          placeholder={history ? 'Quote number, product or service' : 'Search products and services'}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); void open() }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (matches.length === 1) pick(matches[0])
            }
          }} />
      </div>
      {results === undefined && <p role="status" className="p-3 text-sm">Loading products…</p>}
      {results === null && <p role="alert" className="p-3 text-sm text-amber-800">Could not load products. You can enter the details below or reopen this list to retry.</p>}
      {results && !matches.length && !withoutItems.length && <p role="status" className="p-3 text-sm text-stone-600">
        {history && !results.products.length && !results.withoutItems.length ? 'No other quotes for this customer. Try the quote price list or enter the details below.' :
          'No matching products. Try another search or enter the details below.'}
      </p>}
      {matches.length > 0 && <ul className="mt-1 max-h-56 divide-y divide-stone-100 overflow-y-auto">
          {matches.map(product => <li key={product.id}>
            <button type="button" onClick={() => pick(product)}
              className="flex w-full items-start justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-stone-50 focus-visible:bg-stone-100">
              <span className="min-w-0 wrap-anywhere font-bold text-stone-900">
                {product.name}
                {product.quote && <span className="block text-xs font-semibold text-stone-600">
                  {product.quote.quote_number} · {formatShortDate(product.quote.issued_on)} · {product.quote.status} · Qty {product.quantity}
                </span>}
                <span className="block text-xs font-normal text-stone-600">
                  {productBilling.find(option => option.value === product.billing)?.label}
                  {product.review && <span className="font-semibold text-amber-800"> · Manual review</span>}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs tabular-nums">
                <strong className="block">{product.sell === null ? 'Price needed' : 'Sell ' + money(product.sell)}</strong>
                <span className="text-stone-600">{product.cost === null ? 'Cost unknown' : 'Cost ' + money(product.cost)}</span>
              </span>
            </button>
          </li>)}
        </ul>}
      {withoutItems.length > 0 && <div className="mt-2 border-t border-stone-200 p-2 text-xs leading-5 text-stone-600">
        <div className="flex flex-wrap justify-between gap-2 font-bold">
          <span>Quotes without products ({withoutItems.length})</span>
          <button type="button" onClick={() => void open('quotes')} className="text-red-700 hover:underline">Refresh quotes</button>
        </div>
        <p>Open a quote in a new tab to add its products, then refresh this list. Products saved on a won quote with a win date count towards revenue automatically.</p>
        <ul className="mt-1 max-h-36 divide-y divide-stone-100 overflow-y-auto">
          {withoutItems.map(quote => <li key={quote.id}>
            <a href={'/quotes/' + quote.id + '#products'} target="_blank" rel="noopener noreferrer"
              className="flex flex-wrap items-center justify-between gap-2 rounded px-1 py-2 hover:bg-stone-50">
              <span className="wrap-anywhere"><strong>{quote.quote_number}</strong> · {formatShortDate(quote.issued_on)} · {quote.status}</span>
              <span className="inline-flex items-center gap-1 font-bold text-red-700">Add products <ExternalLink size={13} aria-hidden /></span>
            </a>
          </li>)}
        </ul>
      </div>}
    </div>}
  </div>
}
