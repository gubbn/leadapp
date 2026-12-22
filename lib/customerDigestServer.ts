import 'server-only'

import { buildCustomerDigest, digestWeek, type CustomerDigestItems, type CustomerDigestReport } from './customerDigest'
import { customerLookaheadEnd } from './maintenanceVisits'
import { sendM365Mail } from './m365Graph'
import type { createSupabaseAdminClient } from './supabaseAdmin'
import { buildTodayActions, loadTodayQueue } from './todayActions'
import type { DigestCadence } from './userSettings'
import type { ProductExpiry } from './productExpiries'

export type DigestClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>

type DigestDataFailure = 'credentials' | 'permissions' | 'schema' | 'unavailable'
type DigestDataResult = { items: CustomerDigestItems; failure: null } | { items: null; failure: DigestDataFailure }

export const DIGEST_DATA_MESSAGES: Record<DigestDataFailure, string> = {
  credentials: 'Supabase rejected the digest server key. Check SUPABASE_SERVICE_ROLE_KEY in Vercel Production.',
  permissions: 'The digest server does not have permission to read the report. Check the Supabase server key and report grants.',
  schema: 'The digest database setup is incomplete. Check the CRM, warranty and maintenance migrations in the Compass Supabase project.',
  unavailable: 'The digest report is temporarily unavailable. Check the Compass server logs for details.',
}

export async function loadDigestItems(client: DigestClient, today: string, cadences: DigestCadence[]): Promise<DigestDataResult> {
  const start = cadences.includes('weekly') ? digestWeek(today).start : today
  const [report, queue] = await Promise.all([
    client.rpc('customer_digest_items', { start_date: start, end_date: customerLookaheadEnd(today) }),
    loadTodayQueue(client, 'shared-digest'),
  ])
  const items = report.data as CustomerDigestReport | null
  if (!report.error && !queue.error && Array.isArray(items?.warranties) && Array.isArray(items.visits)) {
    return { items: { ...items, todayActions: buildTodayActions(queue, today), quotes: queue.quotes }, failure: null }
  }

  const code = (report.error ?? queue.error)?.code
  const status = report.status
  let failure: DigestDataFailure = 'unavailable'
  if (code === '42501') failure = 'permissions'
  else if (status === 401) failure = 'credentials'
  else if (['PGRST202', 'PGRST204', 'PGRST205', '42883', '42P01', '42703'].includes(code ?? '')) failure = 'schema'
  console.error('Compass digest report unavailable', { failure, status, code })
  return { items: null, failure }
}

export async function sendClaimedDigest(client: DigestClient, {
  address, cadence, today, items, key, test = false, legacyWeeklyClaim = false, adminExpiries,
}: {
  address: string
  cadence: DigestCadence
  today: string
  items: CustomerDigestItems
  key: string
  test?: boolean
  legacyWeeklyClaim?: boolean
  adminExpiries?: ProductExpiry[] | null
}) {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
  const parsedUrl = configuredUrl && URL.canParse(configuredUrl) ? new URL(configuredUrl) : null
  const appUrl = parsedUrl?.protocol === 'https:' || parsedUrl?.protocol === 'http:' ? parsedUrl : undefined
  const digest = buildCustomerDigest(items, today, customerLookaheadEnd(today), cadence, appUrl, test, adminExpiries)

  const deliveries = client.from(legacyWeeklyClaim ? 'customer_digest_deliveries' : 'compass_digest_deliveries')
  const claimQuery = legacyWeeklyClaim
    ? deliveries.upsert({ week_of: today }, { onConflict: 'week_of', ignoreDuplicates: true }).select('week_of')
    : deliveries.upsert({ delivery_key: key, recipient: address }, { onConflict: 'delivery_key,recipient', ignoreDuplicates: true }).select('delivery_key')
  const { data: claim, error } = await claimQuery.maybeSingle()
  if (error) return 'unavailable'
  if (!claim) return 'already_claimed'

  let status: 'accepted' | 'failed' = 'failed'
  try {
    const result = await sendM365Mail({ to: address, ...digest, signal: AbortSignal.timeout(20_000) })
    if (result.accepted) status = 'accepted'
  } catch {
    // Keep the claim if the connection failed after Graph accepted the message.
  }

  const update = deliveries.update({ status })
  const result = await (legacyWeeklyClaim
    ? update.eq('week_of', today)
    : update.eq('delivery_key', key).eq('recipient', address))
  return result.error ? 'unavailable' : status
}
