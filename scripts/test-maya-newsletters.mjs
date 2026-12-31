import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { approvalSQL, startState, syncNewsletters, updateSQL } from './maya-newsletters.mjs'
import { sentItems } from './sync-maya-newsletters.mjs'

const target = '00000000-0000-0000-0000-000000000001'
const subject = 'June’s news'
const approved = '2025-06-30T12:00:00Z'
const start = Date.parse('2025-06-30T08:00:00Z')
const now = Date.parse('2025-07-01T09:00:00Z')
const recipient = address => ({ emailAddress: { address } })
function mail(extra = {}) {
  return {
    id: 'mail-1', subject, isDraft: false, from: recipient('marketing@fixingit.tech'),
    toRecipients: [recipient(' First@example.invalid ')], ccRecipients: [], bccRecipients: [],
    sentDateTime: '2025-06-30T23:10:00Z',
    internetMessageHeaders: [{ name: 'Message-ID' }], ...extra,
  }
}
const hq = { paused: false, approvals: [{ subject, approved, expires: null }] }
const options = { target, now, hq, state: startState(target, start), messages: () => [mail()] }
const forbidden = () => assert.fail('Unexpected call')
const ok = matched => ({ ok: true, matched, contacts: matched, companies: matched })

test('requires the exact approved subject at send time and excludes replies, Ben, drafts and other mailboxes', async () => {
  const ignored = [
    { subject: subject.toUpperCase() }, { subject: 'Re: ' + subject }, { subject: 'Fw: ' + subject },
    { isDraft: true }, { from: recipient('another@example.invalid') },
    { sentDateTime: '2025-06-30T11:59:59Z' }, { sentDateTime: new Date(now).toISOString() },
    { sentDateTime: 'invalid' }, { sentDateTime: '2025-07-01T00:00:00Z' },
    ...['X-FixingIt-HQ', 'In-Reply-To', 'References'].map(name => ({ internetMessageHeaders: [{ name }] })),
  ]
  const result = await syncNewsletters({
    ...options, hq: { ...hq, approvals: [{ subject, approved, expires: '2025-07-01T00:00:00Z' }] },
    messages: () => ignored.map(mail), update: forbidden,
  })
  assert.equal(result.counts.matched, 0)
  for (const source of [{ paused: false, approvals: [] }, { ...hq, paused: true }]) {
    const { state } = await syncNewsletters({ ...options, hq: source, messages: forbidden, update: forbidden })
    assert.equal(state.through, source.paused ? start : now)
  }
})

test('no backfill or mismatched mailbox and no checkpoint advancement on partial data or failed writes', async () => {
  const state = startState(target, now - 60_000)
  await syncNewsletters({ ...options, state, update: forbidden })
  await assert.rejects(syncNewsletters({ ...options, target: 'another', messages: forbidden }), /Invalid sync state/)
  await assert.rejects(syncNewsletters({ ...options, messages: () => [mail({ internetMessageHeaders: [] })] }), /evidence/)
  await assert.rejects(syncNewsletters({ ...options, update: () => ({ ok: false }) }), /Compass result/)
  async function* partial() { yield mail(); throw Error('page failed') }
  await assert.rejects(syncNewsletters({ ...options, messages: partial, update: forbidden }), /page failed/)
  assert.deepEqual(options.state, startState(target, start))
  assert.throws(() => updateSQL([["invalid' recipient", now]]), /Invalid receipt/)
})

test('deduplicates external To, CC and BCC, hides message data and catches late copies once', async () => {
  const messages = () => [mail({
    ccRecipients: [recipient('FIRST@example.invalid'), recipient('second@example.invalid')],
    bccRecipients: [recipient('office@fixingit.tech'), recipient('third@example.invalid')],
  })]
  const result = await syncNewsletters({ ...options, messages, update(sql) {
    assert.doesNotMatch(sql, /@|June|mail-1/)
    assert.equal(sql.match(/::timestamptz/g).length, 3)
    return ok(3)
  } })
  assert.doesNotMatch(JSON.stringify(result.state), /@|June|mail-1/)
  await syncNewsletters({ ...options, state: result.state, messages, update: forbidden })
  const late = await syncNewsletters({
    ...options, state: result.state, now: now + 900_000,
    messages: () => [mail(), mail({ id: 'late' })], update: () => ok(1),
  })
  assert.equal(late.counts.matched, 1)
})

test('large sends are batched and retried from the previous checkpoint if any batch fails', async () => {
  const messages = () => [mail({ bccRecipients: Array.from({ length: 250 }, (_, i) => recipient(i + '@example.invalid')) })]
  let calls = 0
  await assert.rejects(syncNewsletters({ ...options, messages, update() {
    if (++calls === 2) throw Error('temporary error')
    return ok(250)
  } }), /temporary error/)
  assert.equal(calls, 2)
  const { counts } = await syncNewsletters({ ...options, messages, update: sql => ok(sql.match(/::timestamptz/g).length) })
  assert.equal(counts.matched, 251)
})

test('Graph uses only GET and follows pagination only within Marketing Sent Items', async () => {
  const endpoint = 'https://graph.microsoft.com/v1.0/users/' + target + '/mailFolders/sentitems/messages'
  async function scan(next) {
    let pages = 0
    const items = []
    for await (const item of sentItems({ target, token: 'fixture', start, end: now, request(url, init) {
      assert.equal(init.method, 'GET')
      assert.equal(init.redirect, 'error')
      assert.ok(url.startsWith(endpoint + '?'))
      if (pages === 0) {
        const query = new URL(url).searchParams
        assert.doesNotMatch(query.get('$select'), /body/i)
        assert.equal(query.get('$filter'), 'sentDateTime ge ' + new Date(start).toISOString() + ' and sentDateTime lt ' + new Date(now).toISOString())
      } else {
        assert.equal(url, next)
      }
      return Response.json({ value: [++pages], '@odata.nextLink': pages === 1 ? next : undefined })
    } })) items.push(item)
    return items
  }
  assert.deepEqual(await scan(endpoint + '?page=2'), [1, 2])
  await assert.rejects(scan('https://example.invalid/messages'), /Invalid Sent Items page/)
  await assert.rejects(scan(endpoint.replace('sentitems', 'inbox')), /Invalid Sent Items page/)
})

// Optional disposable PostgreSQL integration test. Never connects to a hosted database.
const require = createRequire(import.meta.url)
let pg
try { pg = require.resolve('@electric-sql/pglite') } catch { /* See docs/maya-newsletter-sync.md. */ }

test('HQ approval history and Compass updates on disposable PostgreSQL', { skip: !pg && 'Install PGlite to run this test' }, async t => {
  const { PGlite } = require(pg)
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create schema hq_local;
    create table hq_local.events(revision serial primary key, event jsonb, recorded_at timestamptz);
    create table hq_local.rehearsal(singleton boolean default true, board jsonb);
    create table companies(id integer primary key, maya_last_contact_date date,
      last_contact_date date default '2025-01-01', ben_last_contact_date date default '2025-02-01');
    create table contacts(id serial primary key, company_id integer references companies, email text, is_active boolean default false,
      maya_last_contact_date date, last_contact_date date default '2025-03-01', ben_last_contact_date date default '2025-04-01');
    insert into companies(id, maya_last_contact_date) values (1,null),(2,'2025-09-01'),(3,null);
    insert into contacts(company_id,email,maya_last_contact_date) values
      (1,'FIRST@example.invalid  ',null),(1,'second@example.invalid',null),
      (2,'third@example.invalid','2025-08-01'),(3,'duplicate@example.invalid',null),
      (1,'Duplicate@example.invalid',null),(null,'unlinked@example.invalid',null),
      (1,'other@example.invalid',null);
  `)
  const board = { stopped: false, paused: [], newsletters: [{ approved: true, month: '2025-06', subject }] }
  await db.query('insert into hq_local.rehearsal(board) values ($1)', [JSON.stringify(board)])
  for (const [time, approval] of [['2025-06-29T12:00:00Z', true], ['2025-06-29T16:00:00Z', false], [approved, true]]) {
    const event = {
      category: 'decision', people: ['Maya'], ids: ['LETTER-2025-06'],
      title: approval ? 'Newsletter approved for manual use' : 'Monthly newsletter ready for review',
      detail: ['2025-06 · Theme · Version 1', subject, 'preview', 'body', 'checks'].join('\n\n'),
    }
    await db.query('insert into hq_local.events(event,recorded_at) values ($1,$2)', [JSON.stringify(event), time])
  }
  const source = (await db.exec(approvalSQL))[1].rows[0].json_build_object
  assert.equal(source.approvals.length, 2)
  assert.equal(Date.parse(source.approvals.find(a => a.expires).expires), Date.parse('2025-06-29T16:00:00Z'))
  const messages = () => [
    mail({ bccRecipients: ['third', 'duplicate', 'unlinked', 'unknown'].map(name => recipient(name + '@example.invalid')) }),
    mail({ id: 'earlier', sentDateTime: '2025-06-30T13:00:00Z', toRecipients: [recipient('second@example.invalid')] }),
  ]
  const update = async sql => (await db.query(sql)).rows[0]
  const run = () => syncNewsletters({ ...options, hq: source, messages, update })
  assert.deepEqual((await run()).counts, { matched: 3, skipped: 3, contacts: 2, companies: 1 })
  assert.deepEqual((await run()).counts, { matched: 3, skipped: 3, contacts: 0, companies: 0 })
  const dates = async table => (await db.query('select maya_last_contact_date::text as day from ' + table + ' order by id')).rows.map(r => r.day)
  assert.deepEqual(await dates('contacts'), ['2025-07-01', '2025-06-30', '2025-08-01', null, null, null, null])
  assert.deepEqual(await dates('companies'), ['2025-07-01', '2025-09-01', null])
  assert.equal((await db.query("select bool_and(last_contact_date='2025-03-01' and ben_last_contact_date='2025-04-01' and not is_active) as ok from contacts")).rows[0].ok, true)
  assert.equal((await db.query("select bool_and(last_contact_date='2025-01-01' and ben_last_contact_date='2025-02-01') as ok from companies")).rows[0].ok, true)

  // A failure on the company write must also undo the person's date.
  await db.exec("alter table companies add constraint test_reject check (maya_last_contact_date <> '2025-07-02')")
  await assert.rejects(syncNewsletters({
    ...options, now: Date.parse('2025-07-03T13:00:00Z'), update,
    messages: () => [mail({ id: 'later', sentDateTime: '2025-07-02T13:00:00Z' })],
  }), /test_reject/)
  assert.equal((await dates('contacts'))[0], '2025-07-01')
})
