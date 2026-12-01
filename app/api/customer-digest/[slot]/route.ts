import { createHash, timingSafeEqual } from 'node:crypto'
import { buildCustomerDigest, customerDigestDate, type CustomerDigestItems } from '@/lib/customerDigest'
import { customerLookaheadEnd } from '@/lib/maintenanceVisits'
import { getM365ConfigStatus, sendM365Mail } from '@/lib/m365Graph'
import { isValidEmail } from '@/lib/marketingImportHelpers'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'

export const maxDuration = 60

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return Response.json({ error: 'The digest scheduler is disabled.' }, { status: 503 })

  const hash = (value: string) => createHash('sha256').update(value).digest()
  if (!timingSafeEqual(hash(request.headers.get('authorization') ?? ''), hash(`Bearer ${secret}`))) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  const today = customerDigestDate()
  if (!today) return Response.json({ status: 'outside_schedule' })

  const recipient = process.env.CUSTOMER_DIGEST_RECIPIENT?.trim()
  const client = createSupabaseAdminClient()
  if (!recipient || !isValidEmail(recipient) || !client || !getM365ConfigStatus().ready) {
    return Response.json({ error: 'The digest recipient, database or Microsoft 365 is unavailable.' }, { status: 503 })
  }

  const deliveries = client.from('customer_digest_deliveries')
  const { data: previous, error: lookupError } = await deliveries.select('status').eq('week_of', today).maybeSingle()
  if (lookupError) return Response.json({ error: 'Could not check weekly digest delivery.' }, { status: 500 })
  if (previous) return Response.json({ status: previous.status })

  const end = customerLookaheadEnd(today)
  const { data: rawItems, error: itemsError } = await client.rpc('customer_digest_items', {
    start_date: today,
    end_date: end,
  })
  const items = rawItems as CustomerDigestItems | null
  if (itemsError || !Array.isArray(items?.warranties) || !Array.isArray(items.visits)) {
    return Response.json({ error: 'Could not read the digest items.' }, { status: 500 })
  }

  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
  const parsedUrl = configuredUrl && URL.canParse(configuredUrl) ? new URL(configuredUrl) : null
  const appUrl = parsedUrl?.protocol === 'https:' || parsedUrl?.protocol === 'http:' ? parsedUrl : undefined
  const digest = buildCustomerDigest(items, today, end, appUrl)

  const { data: claim, error: claimError } = await deliveries
    .upsert({ week_of: today }, { onConflict: 'week_of', ignoreDuplicates: true })
    .select('week_of').maybeSingle()
  if (claimError) return Response.json({ error: 'Could not claim the weekly digest.' }, { status: 500 })
  if (!claim) return Response.json({ status: 'already_claimed' })

  let status = 'failed'
  try {
    const result = await sendM365Mail({ to: recipient, ...digest, signal: AbortSignal.timeout(25_000) })
    if (result.accepted) status = 'accepted'
  } catch {
    // Retain the claim because Graph may have accepted the email before the connection failed.
  }

  const { error: deliveryError } = await deliveries.update({ status }).eq('week_of', today)
  if (deliveryError) return Response.json({ error: 'Could not record the digest delivery result.' }, { status: 500 })
  if (status === 'failed') return Response.json({ error: 'Microsoft 365 acceptance could not be confirmed.' }, { status: 502 })
  return Response.json({ status, warranties: items.warranties.length, visits: items.visits.length })
}
