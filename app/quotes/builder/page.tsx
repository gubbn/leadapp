import { notFound, redirect } from 'next/navigation'
import { quoteAccount } from '@/lib/priceAccess'
import { sellingCatalogue } from '@/lib/priceList'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { suppliers } from '@/lib/quoteSuppliers'
import { quoteToday } from '@/lib/quoteActions'
import Builder from './Builder'

export const metadata = { title: 'Quote builder' }

export default async function QuoteBuilderPage() {
  const account = await quoteAccount()
  if (!account) redirect('/login?next=/quotes/builder')
  if (!account.canBuild) notFound()
  const internal = account.role !== 'none'
  const book = await readCatalogue()
  const catalogue = internal || !book ? book : sellingCatalogue(book)
  const { pax, gateways, warning } = suppliers()
  return <Builder catalogue={catalogue} today={quoteToday()} internal={internal} canManageProfit={account.canManageProfit}
    sources={internal ? { pax, gateways: gateways.map(s => s.name), warning } : { pax: false, gateways: [], warning: '' }} />
}
