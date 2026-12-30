import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createClient } from '@supabase/supabase-js'
import ts from 'typescript'

const modules = {}
for (const name of ['companyTags', 'crm', 'quoteActions', 'todayActions', 'warrantyImportHelpers', 'dailyLeads']) {
  const source = readFileSync(new URL('../lib/' + name + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, id => modules[id])
  modules['./' + name] = exports
}
const { loadDailyLeads, loadMonthlyBenLeads, loadBenCompaniesForMonth } = modules['./dailyLeads']
const company = (created_at, ...tags) => ({ id: created_at, created_at, tags })

function report(end, rows, failSecondPage = false) {
  const client = createClient('https://fixture.invalid', 'test', {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const { pathname, searchParams: query } = new URL(input)
      assert.equal(pathname, '/rest/v1/companies')
      assert.equal(query.get('select'), Array.isArray(end) ? 'created_at,tags' : 'id,company_name,location,created_at,tags')
      assert.equal(query.get('order'), 'created_at.asc,id.asc')
      const [from, until] = query.getAll('created_at')
      const matches = rows.filter(row => row.created_at >= from.slice(4) && row.created_at < until.slice(3))
      const start = Number(query.get('offset'))
      if (failSecondPage && start) return Response.json({ message: 'Unavailable' }, { status: 403 })
      const page = matches.slice(start, start + Number(query.get('limit')))
      return Response.json(page, { headers: { 'content-range': start + '-' + (start + page.length - 1) + '/' + matches.length } })
    } },
  })
  const load = Array.isArray(end) ? loadMonthlyBenLeads : end.length === 7 ? loadBenCompaniesForMonth : loadDailyLeads
  return load(client, end, new AbortController().signal)
}

test('the strategy counts the same companies as daily leads across UK month boundaries', async () => {
  const rows = [
    company('2027-03-31T22:59:59Z', '#ben'),
    company('2027-03-31T23:00:00Z', 'Ben', '#BEN'),
    company('2027-04-01T00:00:00Z', '#benjamin'),
    company('2027-04-30T23:00:00Z', '#ben'),
    company('2027-06-30T23:00:00Z', '#ben'),
  ]
  assert.deepEqual(await report(['2027-04', '2027-05', '2027-06'], rows), {
    '2027-04': 1, '2027-05': 1, '2027-06': 0,
  })
  assert.deepEqual(await report([], rows), {})
  assert.equal((await report('2027-04-01', rows)).at(-1).leads[0].id, rows[1].id)
  assert.deepEqual((await report('2027-04', rows)).map(lead => lead.id), [rows[1].id])
  assert.deepEqual((await report('2027-05', rows)).map(lead => lead.id), [rows[3].id])
  assert.deepEqual(await report('2027-06', rows), [])
})

test('monthly company details match the Scorecard total and show newest first across year end', async () => {
  const rows = [
    company('2026-11-30T23:59:59Z', '#ben'),
    { ...company('2026-12-01T00:00:00Z', '#BEN', 'ben'), id: 'a', company_name: ' Example ', location: 'York' },
    company('2026-12-12T12:00:00Z', '#benjamin', '#ben-test'),
    { ...company('2026-12-31T23:59:59Z', '#ben'), id: 'b', company_name: null, location: null },
    company('2027-01-01T00:00:00Z', '#ben'),
  ]
  const leads = await report('2026-12', rows)
  assert.equal(leads.length, (await report(['2026-12'], rows))['2026-12'])
  assert.deepEqual(leads, [
    { id: 'b', name: 'Unnamed company', location: null, createdAt: '2026-12-31T23:59:59Z' },
    { id: 'a', name: 'Example', location: 'York', createdAt: '2026-12-01T00:00:00Z' },
  ])
})

test('counts each matching company once by UK creation date across the spring clock change', async () => {
  const days = await report('2026-04-02', [
    company('2026-03-26T23:59:59Z', '#ben'),
    company('2026-03-27T00:00:00Z', '#Ben', '#ben', '#other'),
    company('2026-03-28T12:00:00Z', '#benjamin', '#ben-test'),
    company('2026-03-29T22:59:59Z', '#ben'),
    { ...company('2026-03-29T23:00:00Z', 'Ben'), id: 'a', company_name: 'First', location: 'York' },
    { ...company('2026-03-30T12:00:00Z', '#ben'), id: 'b', company_name: null, location: null },
    company('2026-04-02T23:00:00Z', '#ben'),
  ])
  assert.equal(days[0].date, '2026-03-27')
  assert.equal(days[6].date, '2026-04-02')
  assert.deepEqual(days.map(day => day.count), [1, 0, 1, 2, 0, 0, 0])
  assert.deepEqual(days[3].leads, [
    { id: 'a', name: 'First', location: 'York', createdAt: '2026-03-29T23:00:00Z' },
    { id: 'b', name: 'Unnamed company', location: null, createdAt: '2026-03-30T12:00:00Z' },
  ])
  assert.deepEqual(days[1].leads, [])
  assert.ok(days.every(day => day.count === day.leads.length))
})

test('includes both repeated autumn hours and shows zero days across a year boundary', async () => {
  const days = await report('2026-10-31', [
    company('2026-10-24T23:00:00Z', '#ben'),
    company('2026-10-25T00:30:00Z', '#ben'),
    company('2026-10-25T01:30:00Z', '#ben'),
  ])
  assert.deepEqual(days.map(day => day.count), [3, 0, 0, 0, 0, 0, 0])
  const empty = await report('2027-01-01', [])
  assert.equal(empty[0].date, '2026-12-26')
  assert.deepEqual(empty.map(day => day.count), [0, 0, 0, 0, 0, 0, 0])
})

test('includes later pages and never returns partial figures on a failed page', async () => {
  const rows = Array.from({ length: 501 }, (_, i) => ({ ...company('2026-08-07T10:00:00Z', '#ben'), id: String(i) }))
  const day = (await report('2026-08-07', rows))[6]
  assert.equal(day.count, 501)
  assert.deepEqual(day.leads.map(lead => lead.id), rows.map(row => row.id))
  await assert.rejects(report('2026-08-07', rows, true), { message: 'Unavailable' })
  const month = await report('2026-08', rows)
  assert.deepEqual(month.map(lead => lead.id), rows.map(row => row.id).reverse())
  await assert.rejects(report('2026-08', rows, true), { message: 'Unavailable' })
})
