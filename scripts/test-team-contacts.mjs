import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createClient } from '@supabase/supabase-js'
import ts from 'typescript'

const source = readFileSync(new URL('../lib/teamContacts.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const api = {}
new Function('exports', outputText)(api)
const { loadContactedPeople, formatContactTime, loadBenOutreach } = api

test('reads the whole plan once and only fills missing months with zero after success', async () => {
  let requests = 0
  const client = createClient('https://fixture.invalid', 'fixture', {
    auth: { persistSession: false },
    global: { fetch: async (input, options) => {
      requests++
      assert.equal(new URL(input).pathname, '/rest/v1/rpc/ben_outreach_counts')
      assert.deepEqual(JSON.parse(options.body), { p_from: '2026-12-01', p_through: '2027-01-01' })
      if (requests > 1) return Response.json({ message: 'Unavailable' }, { status: 403 })
      return Response.json([{ month_key: '2027-01', first_contacts: '3', follow_ups: '5' }])
    } },
  })
  const signal = new AbortController().signal
  const months = ['2026-12', '2027-01']
  assert.deepEqual(await loadBenOutreach(client, [], signal), {})
  assert.deepEqual(await loadBenOutreach(client, months, signal), {
    '2026-12': { contacts: 0, followUps: 0 },
    '2027-01': { contacts: 3, followUps: 5 },
  })
  assert.equal(requests, 1)
  await assert.rejects(loadBenOutreach(client, months, signal), { message: 'Unavailable' })
})

function activity(id, contactId, agent = 'Ben') {
  return {
    id, contact_id: contactId, contact_agent: agent, activity_type: 'email',
    occurred_at: '2027-04-12T09:00:00Z',
    contacts: { first_name: ' Alex ', last_name: 'Smith', email: contactId + '@example.invalid' },
    companies: { id: 'c1', company_name: 'Example Ltd' },
  }
}

function load(rows, agent, failPage = false) {
  const client = createClient('https://fixture.invalid', 'fixture', {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const { pathname, searchParams: query } = new URL(input)
      assert.equal(pathname, '/rest/v1/crm_activities')
      assert.equal(query.get('contact_agent'), 'eq.' + agent)
      assert.equal(query.get('contact_id'), 'not.is.null')
      assert.equal(query.get('order'), 'occurred_at.desc,id.asc')
      assert.deepEqual(query.getAll('occurred_at'), [
        'gte.2027-04-01 00:00:00 Europe/London', 'lt.2027-05-01 00:00:00 Europe/London',
      ])
      const filtered = rows.filter(row => row.contact_agent === agent && row.contact_id)
      const start = Number(query.get('offset'))
      if (failPage && start) return Response.json({ message: 'Unavailable' }, { status: 403 })
      const page = filtered.slice(start, start + Number(query.get('limit')))
      return Response.json(page, { headers: { 'content-range': '*/' + filtered.length } })
    } },
  })
  return loadContactedPeople(client, '2027-04', agent, new AbortController().signal)
}

test('groups all interactions by person, keeping identical names and different agents separate', async () => {
  const rows = [
    activity('a', 'p1'), activity('b', 'p2'), activity('c', 'p1', 'Maya'), activity('d', null),
    { ...activity('e', 'p1'), activity_type: 'call', occurred_at: '2027-04-08T00:00:00Z' },
  ]
  const ben = await load(rows, 'Ben')
  assert.deepEqual(ben.map(p => p.id), ['p1', 'p2'])
  assert.equal(ben[0].name, 'Alex Smith')
  assert.deepEqual(ben[0].activities.map(a => a.activity_type), ['email', 'call'])
  assert.equal(ben[0].activities[0].companies.id, 'c1')
  const maya = await load(rows, 'Maya')
  assert.equal(maya.length, 1)
  assert.deepEqual(maya[0].activities.map(a => a.id), ['c'])
  assert.deepEqual(await load([], 'Maya'), [])
})

test('preserves unnamed contacts and paginates without duplicating a person on the next page', async () => {
  const rows = Array.from({ length: 500 }, (_, index) => activity(String(index), 'p' + index))
  rows.push(activity('500', 'p0'))
  rows.push({ ...activity('501', 'extra'), contacts: { email: 'extra@example.invalid' } })
  rows.push({ ...activity('502', 'unknown'), contacts: null, companies: null })
  const people = await load(rows, 'Ben')
  assert.equal(people.length, 502)
  assert.equal(people[0].activities.length, 2)
  assert.equal(people[500].name, 'extra@example.invalid')
  assert.equal(people[501].name, 'Unnamed contact')
  await assert.rejects(load(rows, 'Ben', true), { message: 'Unavailable' })
})

test('shows UK local dates and recorded times without inventing a time for date-only entries', () => {
  assert.equal(formatContactTime('2027-03-31T23:15:00+00:00'), '1 Apr 2027 · 00:15')
  assert.equal(formatContactTime('2027-04-02T00:00:00Z'), '2 Apr 2027')
  assert.equal(formatContactTime('2026-12-31T23:30:00Z'), '31 Dec 2026 · 23:30')
})
