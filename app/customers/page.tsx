import { redirect } from 'next/navigation'
import { uuid } from '@/lib/authPolicy'
import { getSettingsAccount } from '@/lib/userSettingsServer'
import CustomerDirectory from './CustomerDirectory'
import { customerValues } from './revenueActions'

export default async function CustomersPage({ searchParams }: {
  searchParams: Promise<{ company?: string; quote?: string }>
}) {
  const params = await searchParams
  // Keep links in earlier weekly emails and saved quote bookmarks working.
  const quote = uuid(params.quote)
  let company = uuid(params.company)
  if (!company && quote) {
    const account = await getSettingsAccount()
    if (account?.direct?.administrator) {
      const { data } = await account.supabase.from('quotes').select('company_id').eq('id', quote).maybeSingle()
      company = uuid(data?.company_id)
    }
  }
  if (company) redirect('/companies/' + company + (quote ? '?quote=' + quote : '') + '#revenue')
  return <CustomerDirectory values={await customerValues()} />
}
