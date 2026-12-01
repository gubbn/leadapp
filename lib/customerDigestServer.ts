import 'server-only'

import { buildCustomerDigest, type CustomerDigestItems } from './customerDigest'
import { customerLookaheadEnd } from './maintenanceVisits'
import { sendM365Mail } from './m365Graph'
import type { createSupabaseAdminClient } from './supabaseAdmin'
import type { DigestCadence } from './userSettings'

export type DigestClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>

export async function loadDigestItems(client: DigestClient, today: string) {
  const { data, error } = await client.rpc('customer_digest_items', {
    start_date: today,
    end_date: customerLookaheadEnd(today),
  })
  const items = data as CustomerDigestItems | null
  if (error || !Array.isArray(items?.warranties) || !Array.isArray(items.visits)) return null
  return items
}

export async function sendClaimedDigest(client: DigestClient, {
  address, cadence, today, items, key, test = false, legacyWeeklyClaim = false,
}: {
  address: string
  cadence: DigestCadence
  today: string
  items: CustomerDigestItems
  key: string
  test?: boolean
  legacyWeeklyClaim?: boolean
}) {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
  const parsedUrl = configuredUrl && URL.canParse(configuredUrl) ? new URL(configuredUrl) : null
  const appUrl = parsedUrl?.protocol === 'https:' || parsedUrl?.protocol === 'http:' ? parsedUrl : undefined
  const digest = buildCustomerDigest(items, today, customerLookaheadEnd(today), cadence, appUrl, test)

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
