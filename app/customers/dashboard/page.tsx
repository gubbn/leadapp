import Link from 'next/link'
import { redirect } from 'next/navigation'
import AppHeader from '@/app/components/AppHeader'
import { warrantyToday } from '@/lib/warrantyImportHelpers'
import { customerDashboard } from '../revenueActions'
import RevenueTotals from '../RevenueTotals'
import CustomerBreakdown from './CustomerBreakdown'
import Expiries from './Expiries'

export const metadata = { title: 'Customer dashboard' }

export default async function CustomerDashboardPage({ searchParams }: {
  searchParams: Promise<{ month?: string }>
}) {
  const { month: requested } = await searchParams
  const today = warrantyToday()
  const month = typeof requested === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(requested)
    ? requested : today.slice(0, 7)
  const data = await customerDashboard(month)
  if (!data) redirect('/customers')

  return <main className="min-h-screen bg-stone-100 text-stone-900">
    <AppHeader />
    <div className="border-b border-stone-200 bg-gradient-to-br from-white via-stone-50 to-red-50">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <Link href="/customers" className="text-sm font-bold text-red-700 hover:underline">← Customers</Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Customer dashboard</h1>
          <span className="rounded-full bg-stone-200 px-3 py-1 text-xs font-bold">Admin</span>
        </div>
      </div>
    </div>
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      {'error' in data ? <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{data.error}</p> : <>
        <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm" aria-labelledby="margin-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="margin-title" className="text-xl font-black tracking-tight">Monthly totals</h2>
              <p className="mt-1 text-sm text-stone-600">{data.billedCompanies === 1 ? '1 company' : data.billedCompanies + ' companies'} with scheduled charges · Excluding VAT</p>
            </div>
            <form action="/customers/dashboard" className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs font-bold text-stone-600">Billing month
                <input key={month} name="month" type="month" required defaultValue={month} className="form-input" />
              </label>
              <button className="rounded-xl bg-stone-950 px-4 py-2.5 text-sm font-bold text-white hover:bg-stone-700">Show totals</button>
            </form>
          </div>
          <RevenueTotals total={data.total} />
          {data.missingCosts.length > 0 && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Enter missing costs to calculate spend, profit and margin for this month.</p>
            <div className="mt-1 flex max-h-28 flex-wrap gap-x-4 gap-y-1 overflow-auto">
              {data.missingCosts.map(customer => <Link key={customer.id} className="font-bold underline"
                href={'/companies/' + customer.id + '?month=' + month + '#revenue'}>{customer.name}</Link>)}
            </div>
          </div>}
          <p className="text-xs leading-5 text-stone-600">Includes scheduled products, services and won quote items, even when onboarding is pending. Gross margin is total gross profit divided by total charges.</p>
        </section>
        <CustomerBreakdown rows={data.breakdown} month={month} />
        <Expiries rows={data.expiries} today={today} />
      </>}
    </div>
  </main>
}
