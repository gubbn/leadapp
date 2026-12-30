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
const { loadDailyLeads } = modules['./dailyLeads']
const company = (created_at, ...tags) => ({ created_at, tags })

function report(end, rows, failSecondPage = false) {
  const client = createClient('https://fixture.invalid', 'test', {
    auth: { persistSession: false },
    global: { fetch: async input => {
      const { pathname, searchParams: query } = new URL(input)
      assert.equal(pathname, '/rest/v1/companies')
      assert.equal(query.get('order'), 'created_at.asc,id.asc')
      const [from, until] = query.getAll('created_at')
      const matches = rows.filter(row => row.created_at >= from.slice(4) && row.created_at < until.slice(3))
      const start = Number(query.get('offset'))
      if (failSecondPage && start) return Response.json({ message: 'Unavailable' }, { status: 403 })
      const page = matches.slice(start, start + Number(query.get('limit')))
      return Response.json(page, { headers: { 'content-range': start + '-' + (start + page.length - 1) + '/' + matches.length } })
    } },
  })
  return loadDailyLeads(client, end, new AbortController().signal)
}

test('counts each matching company once by UK creation date across the spring clock change', async () => {
  const days = await report('2026-04-02', [
    company('2026-03-26T23:59:59Z', '#ben'),
    company('2026-03-27T00:00:00Z', '#Ben', '#ben', '#other'),
    company('2026-03-28T12:00:00Z', '#benjamin', '#ben-test'),
    company('2026-03-29T22:59:59Z', '#ben'),
    company('2026-03-29T23:00:00Z', 'Ben'),
    company('2026-03-30T12:00:00Z', '#ben'),
    company('2026-04-02T23:00:00Z', '#ben'),
  ])
  assert.equal(days[0].date, '2026-03-27')
  assert.equal(days[6].date, '2026-04-02')
  assert.deepEqual(days.map(day => day.count), [1, 0, 1, 2, 0, 0, 0])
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
  const rows = Array.from({ length: 501 }, () => company('2026-08-07T10:00:00Z', '#ben'))
  assert.equal((await report('2026-08-07', rows))[6].count, 501)
  await assert.rejects(report('2026-08-07', rows, true), { message: 'Unavailable' })
})
