import { notFound, redirect } from 'next/navigation'
import AppHeader from '@/app/components/AppHeader'
import { quoteAccount } from '@/lib/priceAccess'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { quoteToday } from '@/lib/quoteActions'
import { suppliers } from '@/lib/quoteSuppliers'
import PriceList from './PriceList'

export const metadata = { title: 'Price list' }

export default async function PricesPage() {
  const account = await quoteAccount()
  if (!account) redirect('/login?next=/quotes/prices')
  if (account.role === 'none') notFound()
  const book = await readCatalogue({ includeDeleted: account.canDelete })
  const { pax, gateways, warning } = suppliers()
  return <main className="min-h-screen text-stone-900">
    <AppHeader />
    {book ? <PriceList initial={book.products} today={quoteToday()} editable={account.role === 'editor'} canDelete={account.canDelete}
      sources={{ pax, gateways: gateways.map(s => s.name), warning }} />
      : <p role="alert" className="mx-auto my-8 max-w-3xl rounded-xl bg-red-50 p-5 text-red-700">
        Price list unavailable. Check the imported catalogue and price storage before editing.
      </p>}
  </main>
}
