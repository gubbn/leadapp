import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('../lib/directoryRows.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const api = {}
new Function('exports', outputText)(api)

test('directory filters can match records beyond the first page even with a smaller API limit', async () => {
  const rows = Array.from({ length: 2101 }, (_, id) => ({ id, prospecting: id % 500 === 0 }))
  for (const limit of [1000, 350]) {
    const result = await api.loadDirectoryRows(async (from, to) => ({
      data: rows.slice(from, Math.min(to + 1, from + limit)), count: rows.length, error: null,
    }))
    assert.equal(result.error, null)
    assert.deepEqual(result.data, rows)
    assert.equal(result.data.filter(row => row.prospecting).length, 5)
  }
})

test('empty directories are distinct from failed or incomplete directory reads', async () => {
  const empty = await api.loadDirectoryRows(async () => ({ data: [], count: 0, error: null }))
  assert.deepEqual(empty, { data: [], error: null })
  const failure = { message: 'Unavailable', code: '42703' }
  for (const error of [failure, null]) {
    const result = await api.loadDirectoryRows(async from => from
      ? { data: [], count: 2, error }
      : { data: [{ id: 1 }], count: 2, error: null })
    assert.deepEqual(result.data, [])
    assert.ok(result.error)
    if (error) assert.equal(result.error.code, failure.code)
  }
})
