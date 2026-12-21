import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AlertCircle, ArrowUpRight } from 'lucide-react'
import AppHeader from '@/app/components/AppHeader'
import { uuid } from '@/lib/authPolicy'
import { customerCompanyFilter } from '@/lib/companyTags'
import { deliveryState, type Onboarding } from '@/lib/onboarding'
import { loadCustomer, mailSetup } from '@/lib/onboardingServer'
import { getSettingsAccount } from '@/lib/userSettingsServer'
import { warrantyToday } from '@/lib/warrantyImportHelpers'
import CustomerList, { type Entry } from './CustomerList'
import Workspace, { ExistingCustomer } from './Workspace'

export const metadata: Metadata = { title: 'Customer onboarding' }

type Company = { id: string; company_name: string }
type Summary = { company_id: string; companies: Company; completed: number[]; created_at: string } & (
  { existing_customer: true; jobs: null; target_date: null } |
  { existing_customer: false; jobs: string[]; target_date: string }
)

export default async function OnboardingPage({ searchParams }: {
  searchParams: Promise<{ company?: string }>
}) {
  const requested = (await searchParams).company
  const account = await getSettingsAccount()
  if (!account) redirect('/login?next=%2Fonboarding')
  const db = account.supabase
  const customers = new Map<string, Entry>()
  let problem = ''
  // Keep older checklists accessible even if the company has since changed status.
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from('companies').select('id,company_name')
      .or(customerCompanyFilter).order('id').range(from, from + 499)
    if (error) { problem = 'Could not load the customer list. Refresh to try again.'; break }
    for (const c of data) customers.set(c.id, { ...c, total: 0, done: 0, target: '' })
    if (data.length < 500) break
  }
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from('customer_onboarding')
      .select('company_id,jobs,completed,target_date,existing_customer,created_at,companies!inner(id,company_name)')
      .order('company_id').range(from, from + 499).returns<Summary[]>()
    if (error) {
      problem = ['PGRST205', '42P01', '42703'].includes(error.code)
        ? 'Apply docs/customer-onboarding.sql and docs/onboarding-completion.sql to enable onboarding.'
        : 'Could not load onboarding records. Refresh to try again.'
      break
    }
    for (const plan of data) customers.set(plan.company_id, {
      ...plan.companies, total: plan.jobs?.length ?? 0, done: plan.completed.length, target: plan.target_date ?? '',
      manualAt: plan.existing_customer ? plan.created_at : undefined,
    })
    if (data.length < 500) break
  }
  const entries = [...customers.values()].sort((a, b) => {
    const rank = (c: Entry) => c.manualAt ? 2 : !c.total ? 1 : c.total === c.done ? 2 : 0
    return rank(a) - rank(b) || a.target.localeCompare(b.target) || a.company_name.localeCompare(b.company_name)
  })
  const selected = requested ? customers.get(uuid(requested)) : entries[0]
  // Pin the initial selection before a job update can re-sort the list.
  if (!requested && selected) redirect(`/onboarding?company=${selected.id}`)
  const { engineers, missing } = mailSetup()
  const now = new Date()
  const today = warrantyToday(now)
  const plan = selected?.total ? (await db.from('customer_onboarding').select()
    .eq('company_id', selected.id).eq('existing_customer', false).maybeSingle<Onboarding>()).data : null
  const customer = selected && !selected.total && !selected.manualAt ? await loadCustomer(db, selected.id) : null

  return (
    <>
      <AppHeader />
      <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-10">
        <Link href="/customers" className="text-sm font-bold text-red-700 hover:underline">← Customers</Link>
        <h1 className="mt-3 text-3xl font-black tracking-tight text-stone-950 sm:text-4xl">Customer onboarding</h1>
        <p className="mt-2 text-sm text-stone-600">Send a welcome email and share a checklist with your engineers.</p>
        {problem || missing.length ? (
          <div role="status" className="mt-5 flex gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <div className="min-w-0 break-words">
              {problem && <p>{problem}</p>}
              {!!missing.length && <p>To enable email, configure {missing.join(', ')}.</p>}
            </div>
          </div>
        ) : null}
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
          <CustomerList entries={entries} selected={selected?.id} today={today} />
          <section className="min-w-0 rounded-2xl border border-stone-200 bg-white shadow-sm">
            {selected ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-5 py-5 sm:px-7">
                  <h2 className="min-w-0 break-words text-2xl font-black tracking-tight text-stone-950">{selected.company_name}</h2>
                  <Link href={`/companies/${selected.id}`} className="inline-flex items-center gap-1 text-sm font-bold text-red-700 hover:underline">
                    Company record <ArrowUpRight size={15} />
                  </Link>
                </div>
                {selected.manualAt ? (
                  <ExistingCustomer key={selected.id} company={selected.id} manualAt={selected.manualAt} />
                ) : plan || customer ? (
                  <>
                  {!plan && !problem && <ExistingCustomer key={selected.id + '-existing'} company={selected.id} />}
                  <Workspace key={selected.id} company={selected.id} contacts={customer?.contacts ?? []}
                    blocked={!!customer?.dnc} engineers={engineers} today={today} plan={plan}
                    states={plan ? { welcome: deliveryState(plan, 'welcome', now.getTime()), checklist: deliveryState(plan, 'checklist', now.getTime()) } : null}
                    canSend={!problem && !missing.length} />
                  </>
                ) : <p className="p-6">Could not load this record. Refresh to try again.</p>}
              </>
            ) : (
              <p className="p-8 text-sm text-stone-600">
                {requested ? 'This customer is unavailable. Choose another customer or check their relationship status.'
                  : 'Mark a company as a customer and add an active contact with an email address to begin.'}
              </p>
            )}
          </section>
        </div>
      </main>
    </>
  )
}
