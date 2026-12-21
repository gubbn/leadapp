'use client'

import { customerCompanyFilter } from '@/lib/companyTags'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import AppHeader from '@/app/components/AppHeader'
import ApprovedQuoteBadge from '@/app/components/ApprovedQuoteBadge'
import { formatCurrency, formatShortDate } from '@/lib/crm'
import { supabase } from '@/lib/supabaseClient'
import { LayoutDashboard } from 'lucide-react'
import type { customerValues } from './revenueActions'

type Customer = {
  id: string
  company_name: string
  industry: string | null
  location: string | null
  customer_contract_end: string | null
  contacts: { id: string }[] | null
  quotes: { id: string; status: string; quote_number: string; won_on: string | null; issued_on: string }[] | null
}

const monthLabel = (month: string) => new Intl.DateTimeFormat('en-GB', {
  month: 'short', year: 'numeric', timeZone: 'UTC',
}).format(new Date(month + '-01T00:00:00Z'))
const money = (value?: number) => value === undefined ? '—' : formatCurrency(value / 100, 2)

export default function CustomerDirectory({ values }: { values: Awaited<ReturnType<typeof customerValues>> }) {
  const admin = values !== null
  const amounts = values && 'byCustomer' in values ? values : null
  const [customers, setCustomers] = useState<Customer[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const rows: Customer[] = []
    for (let start = 0; ; start += 500) {
      const { data, error: loadError } = await supabase
        .from('companies')
        .select('id,company_name,industry,location,customer_contract_end,contacts(id),quotes(id,status,quote_number,won_on,issued_on)')
        .or(customerCompanyFilter)
        .order('company_name').order('id').range(start, start + 499)
      if (loadError) { setError(loadError.message); break }
      rows.push(...data as Customer[])
      if (data.length < 500) break
    }
    setCustomers(rows)
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const visibleCustomers = useMemo(() => {
    const term = search.trim().toLowerCase()
    return term ? customers.filter((customer) => [customer.company_name, customer.industry, customer.location].filter(Boolean).join(' ').toLowerCase().includes(term)) : customers
  }, [customers, search])
  const openQuotes = customers.reduce((total, customer) => total + (customer.quotes ?? []).filter((quote) => ['issued', 'chased'].includes(quote.status)).length, 0)

  return (
    <main className="min-h-screen bg-stone-100 text-stone-900">
      <AppHeader />
      <section className="border-b border-stone-200 bg-gradient-to-br from-white via-stone-50 to-red-50">
        <div className="mx-auto max-w-7xl px-4 py-10">
          <p className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-black uppercase tracking-wide text-red-700">Customer zone</p>
          <h1 className="mt-4 text-4xl font-black tracking-tight text-stone-950 md:text-5xl">Every customer, in one place.</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-stone-600">Open a customer to review their contacts, quotes and contract dates.{admin && ' Manage products and margins on their profile.'}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            {admin && <Link href="/customers/dashboard" prefetch={false} className="inline-flex items-center gap-2 rounded-xl bg-stone-950 px-4 py-2.5 text-sm font-bold text-white hover:bg-stone-700">
              <LayoutDashboard size={17} aria-hidden /> Customer dashboard
            </Link>}
            <Link href="/onboarding" className="inline-flex rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700">Customer onboarding →</Link>
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 py-8">
        {error ? <p className="mb-5 rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p> : null}
        <div className={'grid gap-4 ' + (admin ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          <Metric label="Customers" value={customers.length} />
          {admin && <Metric label="Customer value" value={money(amounts?.total)} />}
          <Metric label="Open quotes" value={openQuotes} urgent={openQuotes > 0} />
        </div>
        {amounts && <p className="mt-3 text-sm text-stone-600">Customer value includes scheduled charges from <strong>{monthLabel(amounts.first)} to {monthLabel(amounts.last)}</strong>, including one-offs and excluding VAT. Record contract charges under Revenue &amp; margins on the customer profile.</p>}
        {values && 'error' in values && <p role="alert" className="mt-3 text-sm font-bold text-amber-800">{values.error}</p>}
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <label className="block max-w-xl">
            <span className="text-xs font-black uppercase tracking-wide text-stone-500">Search customers</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Company, industry or location" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-red-500 focus:ring-4 focus:ring-red-50" />
          </label>
        </div>
        {loading ? <p className="mt-6 rounded-2xl bg-white p-8 text-sm font-bold text-stone-500">Loading customers…</p> : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleCustomers.map((customer) => {
              const quoteCount = (customer.quotes ?? []).filter((quote) => ['issued', 'chased'].includes(quote.status)).length
              const approved = (customer.quotes ?? []).filter(q => q.status === 'won')
                .sort((a, b) => (b.won_on ?? b.issued_on).localeCompare(a.won_on ?? a.issued_on))
              return <Link key={customer.id} href={`/companies/${customer.id}`} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-red-200 hover:shadow-md">
                <div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-black text-stone-950">{customer.company_name}</h2><p className="mt-1 text-sm text-stone-500">{[customer.industry, customer.location].filter(Boolean).join(' · ') || 'Details not set'}</p></div><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-black uppercase text-emerald-700">Customer</span></div>
                <div className={'mt-5 grid gap-2 text-center ' + (admin ? 'grid-cols-[1fr_1.5fr_1fr]' : 'grid-cols-2')}>
                  <SmallMetric label="Contacts" value={customer.contacts?.length ?? 0} />
                  {admin && <SmallMetric label="Customer value" value={money(amounts?.byCustomer[customer.id])} />}
                  <SmallMetric label="Open quotes" value={quoteCount} />
                </div>
                {approved.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="wrap-anywhere">Quote {approved[0].quote_number}</span>
                  <ApprovedQuoteBadge status={approved[0].status} />
                  {approved.length > 1 && <span className="text-stone-500">+{approved.length - 1} more approved</span>}
                </div>}
                <p className="mt-4 text-xs font-bold text-stone-500">Contract end: {formatShortDate(customer.customer_contract_end)}</p>
              </Link>
            })}
            {!visibleCustomers.length ? <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-sm text-stone-500">No customers match this search.</p> : null}
          </div>
        )}
      </section>
    </main>
  )
}

function Metric({ label, value, urgent = false }: { label: string; value: string | number; urgent?: boolean }) { return <div className={`rounded-2xl border bg-white p-5 shadow-sm ${urgent ? 'border-red-300 ring-4 ring-red-50' : 'border-stone-200'}`}><p className="text-xs font-black uppercase tracking-wide text-stone-400">{label}</p><p className={`mt-3 wrap-anywhere text-3xl font-black ${urgent ? 'text-red-600' : 'text-stone-950'}`}>{value}</p></div> }
function SmallMetric({ label, value }: { label: string; value: string | number }) { return <div className="min-w-0 wrap-anywhere rounded-xl bg-stone-50 p-2"><p className="text-[9px] font-black uppercase tracking-wide text-stone-400">{label}</p><p className="mt-1 text-sm font-black text-stone-900">{value}</p></div> }
