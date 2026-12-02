import { createHash, timingSafeEqual } from 'node:crypto'
import { customerDigestDate } from '@/lib/customerDigest'
import { DIGEST_DATA_MESSAGES, loadDigestItems, sendClaimedDigest, type DigestClient } from '@/lib/customerDigestServer'
import { getM365ConfigStatus } from '@/lib/m365Graph'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import type { DigestCadence, DigestPreference } from '@/lib/userSettings'
import { legacyDigestEmail, verifiedDigestEmail } from '@/lib/userSettingsServer'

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

  const client = createSupabaseAdminClient()
  if (!client || !getM365ConfigStatus().ready) {
    return Response.json({ error: 'The digest database or Microsoft 365 is unavailable.' }, { status: 503 })
  }

  const isMonday = new Date(`${today}T00:00:00Z`).getUTCDay() === 1
  const legacy = isMonday ? legacyDigestEmail() : null
  const recipients = await digestRecipients(client, isMonday, legacy)
  if (!recipients) return Response.json({ error: 'Could not resolve the digest recipients.' }, { status: 500 })
  if (!recipients.size) return Response.json({ status: 'no_recipients' })

  const report = await loadDigestItems(client, today, [...recipients.values()])
  if (report.failure) return Response.json({ error: DIGEST_DATA_MESSAGES[report.failure] }, { status: 500 })

  const results = await Promise.all(Array.from(recipients, ([address, cadence]) =>
    sendClaimedDigest(client, {
      address, cadence, today, items: report.items, key: `scheduled/${today}`, legacyWeeklyClaim: address === legacy,
    }),
  ))
  const accepted = results.filter((result) => result === 'accepted').length
  const skipped = results.filter((result) => result === 'already_claimed').length
  const failed = results.length - accepted - skipped
  return Response.json({ accepted, skipped, failed }, { status: failed ? 502 : 200 })
}

async function digestRecipients(client: DigestClient, isMonday: boolean, legacy: string | null) {
  const recipients = new Map<string, DigestCadence>()
  if (legacy) recipients.set(legacy, 'weekly')

  let lastId: string | undefined
  while (true) {
    let query = client.from('compass_user_settings').select('user_id,digest_cadence').order('user_id').limit(100)
    if (!legacy) query = query.in('digest_cadence', isMonday ? ['daily', 'weekly'] : ['daily'])
    if (lastId) query = query.gt('user_id', lastId)
    const { data, error } = await query
    if (error) {
      // Keep the configured weekly digest available until the settings schema is deployed.
      if (!lastId && (error.code === 'PGRST205' || error.code === '42P01')) return recipients
      return null
    }

    const settings = data as { user_id: string; digest_cadence: DigestPreference }[]
    const accounts = await Promise.all(settings.map(({ user_id }) => client.auth.admin.getUserById(user_id)))
    for (const [index, account] of accounts.entries()) {
      if (account.error && account.error.status !== 404) return null
      const user = account.data.user
      if (!user) continue
      const preference = settings[index].digest_cadence
      if (legacy === user.email?.trim().toLowerCase()) recipients.delete(legacy)
      const email = verifiedDigestEmail(user)
      if (email && (preference === 'daily' || (isMonday && preference === 'weekly'))) {
        recipients.set(email, preference)
      }
    }

    if (settings.length < 100) break
    lastId = settings[settings.length - 1].user_id
  }

  return recipients
}
