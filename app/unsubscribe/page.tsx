import { notFound } from 'next/navigation'
import Preferences from './Preferences'

export default async function LocalCampaignTest({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  if (process.env.NODE_ENV !== 'development' || (await searchParams).preview !== '1') notFound()
  return <Preferences />
}
