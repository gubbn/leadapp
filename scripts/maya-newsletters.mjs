import { createHash } from 'node:crypto'

const overlap = 24 * 60 * 60 * 1000
const batchSize = 250
const address = recipient => recipient?.emailAddress?.address?.trim().toLowerCase()
const marketing = 'marketing@fixingit.tech'
const digest = value => createHash('sha256').update(value).digest('hex')
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

// HQ records both approval and edits in the audit log. An edit ends the prior
// approval even if it keeps the same subject. Use the approval at send time.
export const approvalSQL = `
begin read only;
with decisions as (
  select letter, recorded_at, event->>'title' as title,
    split_part(event->>'detail', E'\\n\\n', 2) as subject,
    lead(recorded_at) over (partition by letter order by revision) as expires
  from hq_local.events
    cross join lateral jsonb_array_elements_text(event->'ids') as ids(letter)
  where event->>'category' = 'decision' and event->'people' ? 'Maya'
    and letter ~ '^LETTER-[0-9]{4}-[0-9]{2}$'
    and event->>'title' in ('Newsletter approved for manual use', 'Monthly newsletter ready for review')
)
select json_build_object(
  'paused', (board->>'stopped')::boolean or (board->'paused' ? 'Maya'),
  'approvals', coalesce((
    select json_agg(json_build_object(
      'subject', subject, 'approved', recorded_at, 'expires', expires
    )) from decisions
    where title = 'Newsletter approved for manual use'
      and (expires is not null or exists (
        select from jsonb_array_elements(board->'newsletters') as n
        where n->>'approved' = 'true' and 'LETTER-' || (n->>'month') = letter
          and n->>'subject' = subject
      ))
  ), '[]'::json)
) from hq_local.rehearsal where singleton;
commit;`

// Never put an address, subject or other message text into SQL. The privileged
// worker needs a complete address match across active AND inactive contacts.
export function updateSQL(receipts) {
  if (!receipts.length || receipts.length > batchSize) throw Error('Invalid batch')
  const values = receipts.map(([hash, time]) => {
    if (!isDigest(hash) || !Number.isSafeInteger(time) || time <= 0) throw Error('Invalid receipt')
    return "('" + hash + "', '" + new Date(time).toISOString() + "'::timestamptz)"
  })
  // record_team_contact also moves sales dates. Keep this change limited to
  // Maya's two fields, with both rows locked in the same statement.
  return `
with receipts(hash, sent_at) as (values ${values.join(",\n")}),
ready as (
  select not row_security_active('public.contacts')
     and not row_security_active('public.companies')
     and max(sent_at) <= now() as ok from receipts
),
matches as (
  select c.id, c.company_id, r.hash,
    (max(r.sent_at) at time zone 'Europe/London')::date as day,
    count(*) over (partition by r.hash) as people
  from public.contacts c join receipts r
    on encode(sha256(convert_to(lower(trim(c.email)), 'UTF8')), 'hex') = r.hash
  where (select ok from ready)
  group by c.id, c.company_id, r.hash
),
linked as materialized (
  select m.id, m.company_id, m.day
  from matches m join public.companies b on b.id = m.company_id
    join public.contacts c on c.id = m.id and c.company_id = b.id
  where m.people = 1 and encode(sha256(convert_to(lower(trim(c.email)), 'UTF8')), 'hex') = m.hash
  order by b.id, c.id for update of b, c
),
people as (
  update public.contacts c set maya_last_contact_date = l.day
  from linked l where c.id = l.id and c.company_id = l.company_id
    and (c.maya_last_contact_date is null or c.maya_last_contact_date < l.day)
  returning c.id
),
businesses as (
  update public.companies b set maya_last_contact_date = l.day
  from (select company_id, max(day) as day from linked group by company_id) l
  where b.id = l.company_id and (b.maya_last_contact_date is null or b.maya_last_contact_date < l.day)
  returning b.id
)
select ok, (select count(*)::int from linked) as matched,
  (select count(*)::int from people) as contacts,
  (select count(*)::int from businesses) as companies from ready`
}

export function startState(target, now) {
  return { mailbox: digest(target), since: now, through: now, seen: {} }
}

export function approvalWindows({ paused, approvals }) {
  if (typeof paused !== 'boolean' || !Array.isArray(approvals)) throw Error('Check HQ')
  const windows = approvals.map(({ subject, approved, expires }) => {
    const start = Date.parse(approved)
    const end = expires === null ? Infinity : Date.parse(expires)
    if (typeof subject !== 'string' || !subject.trim() || !Number.isFinite(start) || !(end >= start)) {
      throw Error('Invalid newsletter approval')
    }
    return { subject, start, end }
  })
  return { paused, windows }
}

function newsletter(message, approvals, start, end) {
  const time = Date.parse(message.sentDateTime)
  if (message.isDraft !== false || address(message.from) !== marketing ||
      !(time >= start && time < end) || /^(?:re|fw|fwd)\s*:/i.test(message.subject) ||
      !approvals.some(a => a.subject === message.subject && time >= a.start && time < a.end)) return
  const headers = message.internetMessageHeaders
  if (!message.id || !Array.isArray(headers) || !headers.length) throw Error('Missing message evidence')
  if (headers.some(h => /^(?:x-fixingit-hq|in-reply-to|references)$/i.test(h.name))) return
  return time
}

// Keep a short overlap for late Sent Items. Only checkpoint after all Graph
// pages and all database batches succeed. Repeating a batch cannot move dates back.
export async function syncNewsletters({ state, target, now, hq, messages, update }) {
  const { since, through, seen } = state
  if (state.mailbox !== digest(target) || !Number.isSafeInteger(since) || since <= 0 ||
      !Number.isSafeInteger(through) || through < since || now < through ||
      !seen || typeof seen !== 'object' || Array.isArray(seen)) throw Error('Invalid sync state')
  const { paused, windows } = approvalWindows(hq)
  if (paused) return { paused: true, state }

  const start = Math.max(since, through - overlap)
  const approvals = windows.filter(a => a.start < now && a.end > start)
  const next = { ...state, through: now, seen: {} }
  for (const [id, time] of Object.entries(seen)) {
    if (!isDigest(id) || !Number.isSafeInteger(time) || time < since || time > through) throw Error('Invalid receipt history')
    if (time >= now - overlap) next.seen[id] = time
  }
  const latest = new Map()
  const processed = new Set(Object.keys(seen))
  if (approvals.length) {
    for await (const message of messages(start, now)) {
      const time = newsletter(message, approvals, start, now)
      if (!time) continue
      const id = digest(message.id)
      if (processed.has(id)) continue
      processed.add(id)
      if (time >= now - overlap) next.seen[id] = time
      for (const list of [message.toRecipients, message.ccRecipients, message.bccRecipients]) {
        if (!Array.isArray(list)) throw Error('Incomplete recipients')
        for (const recipient of list) {
          const email = address(recipient)
          if (!email || !/^[^\s@]+@[^\s@]+$/.test(email) || email.endsWith('@fixingit.tech')) continue
          const hash = digest(email)
          latest.set(hash, Math.max(time, latest.get(hash) ?? 0))
        }
      }
    }
  }

  const receipts = [...latest]
  const counts = { matched: 0, contacts: 0, companies: 0, skipped: 0 }
  for (let i = 0; i < receipts.length; i += batchSize) {
    const batch = receipts.slice(i, i + batchSize)
    const result = await update(updateSQL(batch))
    if (result.ok !== true || [result.matched, result.contacts, result.companies]
      .some(n => !Number.isInteger(n) || n < 0 || n > batch.length)) throw Error('Check Compass result')
    for (const key of ['matched', 'contacts', 'companies']) counts[key] += result[key]
    counts.skipped += batch.length - result.matched
  }
  return { state: next, counts }
}
