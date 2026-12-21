import { createHash, timingSafeEqual } from 'node:crypto'
import { DIGEST_DATA_MESSAGES, loadDigestItems, sendClaimedDigest, type DigestClient } from '@/lib/customerDigestServer'
import { digestScheduleWindows, dueDigestCadences, type DigestWindow } from '@/lib/digestSchedule'
import { getM365ConfigStatus } from '@/lib/m365Graph'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { DEFAULT_DIGEST_TIME, DIGEST_PREFERENCE_COLUMNS, isDigestTimesSchemaMissing, readDigestTimes, type DigestCadence } from '@/lib/userSettings'
import { legacyDigestEmail, verifiedDigestEmail } from '@/lib/userSettingsServer'
import { expiryRecipients } from '@/lib/digestAdmins'
import { weeklyProductExpiries } from '@/lib/productExpiries'

export const maxDuration = 60

type Recipient = { address: string; cadence: DigestCadence }
type StoredPreferences = Parameters<typeof readDigestTimes>[0] & { user_id: string }

export async function GET(request: Request, context: RouteContext<'/api/customer-digest/[slot]'>) {
  const { slot } = await context.params
  if (!['0800', '0900', 'check'].includes(slot)) return new Response(null, { status: 404 })
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return Response.json({ error: 'The digest scheduler is disabled.' }, { status: 503 })

  const hash = (value: string) => createHash('sha256').update(value).digest()
  if (!timingSafeEqual(hash(request.headers.get('authorization') ?? ''), hash(`Bearer ${secret}`))) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  const windows = digestScheduleWindows(new Date(), slot !== 'check')
  if (!windows.length) return Response.json({ status: 'outside_schedule' })

  const client = createSupabaseAdminClient()
  if (!client || !getM365ConfigStatus().ready) {
    return Response.json({ error: 'The digest database or Microsoft 365 is unavailable.' }, { status: 503 })
  }

  const legacy = legacyDigestEmail()
  const results = []
  for (const today of new Set(windows.map(({ date }) => date))) {
    const dueWindows = windows.filter(({ date }) => date === today)
    const recipients = await digestRecipients(client, dueWindows, legacy)
    if (!recipients) return Response.json({ error: 'Could not resolve the digest recipients.' }, { status: 500 })
    if (!recipients.length) continue

    const report = await loadDigestItems(client, today, recipients.map(({ cadence }) => cadence))
    if (report.failure) return Response.json({ error: DIGEST_DATA_MESSAGES[report.failure] }, { status: 500 })

    const admins = recipients.some(r => r.cadence === 'weekly') ? await expiryRecipients(client) : new Set<string>()
    const products = recipients.some(r => r.cadence === 'weekly' && admins.has(r.address))
      ? await weeklyProductExpiries(client, today).catch(() => null) : undefined
    results.push(...await Promise.all(recipients.map(({ address, cadence }) =>
      sendClaimedDigest(client, {
        address, cadence, today, items: report.items, key: `scheduled/${cadence}/${today}`,
        adminExpiries: cadence === 'weekly' && admins.has(address) ? products : undefined,
        legacyWeeklyClaim: cadence === 'weekly' && address === legacy,
      }),
    )))
  }
  if (!results.length) return Response.json({ status: 'no_recipients' })
  const accepted = results.filter((result) => result === 'accepted').length
  const skipped = results.filter((result) => result === 'already_claimed').length
  const failed = results.length - accepted - skipped
  return Response.json({ accepted, skipped, failed }, { status: failed ? 502 : 200 })
}

async function digestRecipients(client: DigestClient, windows: DigestWindow[], legacy: string | null) {
  const recipients = new Map<string, Recipient>()
  const defaultWeekly = legacy && dueDigestCadences({ daily: null, weekly: DEFAULT_DIGEST_TIME }, windows).includes('weekly') ? legacy : null
  if (defaultWeekly) recipients.set(`weekly/${defaultWeekly}`, { address: defaultWeekly, cadence: 'weekly' })

  let lastId: string | undefined
  let columns = DIGEST_PREFERENCE_COLUMNS
  function loadPreferences() {
    const query = client.from('compass_user_settings').select(`user_id,${columns}`).order('user_id').limit(100)
    return lastId ? query.gt('user_id', lastId) : query
  }

  while (true) {
    const result = await loadPreferences()
    if (!lastId && isDigestTimesSchemaMissing(result.error) && columns !== 'digest_cadence') {
      columns = 'digest_cadence'
      continue
    }
    const { data, error } = result
    if (error) {
      // Keep the configured weekly digest available until the settings schema is deployed.
      if (!lastId && (error.code === 'PGRST205' || error.code === '42P01')) return [...recipients.values()]
      console.error('Compass digest preferences unavailable', { code: error.code })
      return null
    }

    const settings = data as unknown as StoredPreferences[]
    const accounts = await Promise.all(settings.map(async (preferences) => {
      const cadences = dueDigestCadences(readDigestTimes(preferences), windows)
      if (!cadences.length && !defaultWeekly) return null
      const account = await client.auth.admin.getUserById(preferences.user_id)
      return { account, cadences }
    }))
    for (const entry of accounts) {
      if (!entry) continue
      const { account, cadences } = entry
      if (account.error && account.error.status !== 404) {
        console.error('Compass digest account lookup failed', { status: account.error.status })
        return null
      }
      const user = account.data?.user
      if (!user) continue
      if (defaultWeekly === user.email?.trim().toLowerCase()) recipients.delete(`weekly/${defaultWeekly}`)
      const email = verifiedDigestEmail(user)
      if (email) {
        for (const cadence of cadences) recipients.set(`${cadence}/${email}`, { address: email, cadence })
      }
    }

    if (settings.length < 100) break
    lastId = settings[settings.length - 1].user_id
  }

  return [...recipients.values()]
}
