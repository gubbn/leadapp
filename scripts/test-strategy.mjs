import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const modules = {}
for (const name of ['data', 'strategy']) {
  const source = readFileSync(new URL('../app/playbook/' + name + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, id => modules[id])
  modules['./' + name] = exports
}

const { months2027, originalMonths } = modules['./data']
const { metricKey, selectPeriod, monthlyTargets, teamMetrics, planProgress } = modules['./strategy']

test('keeps original months and shares the January checklist and scorecard between plans', () => {
  assert.equal(selectPeriod('2026-12', null, null).month.key, '2026-12')
  assert.equal(selectPeriod('2027-01', null, null).planKey, 'annual')
  assert.equal(selectPeriod('2026-12', 'annual', null).month.key, '2027-01')
  assert.equal(selectPeriod('2027-11', 'original', '2026-08').month.key, '2026-08')
  assert.equal(selectPeriod('2027-11', 'annual', 'bogus').month.key, '2027-11')
  assert.equal(originalMonths.length, 6)
  assert.equal(months2027.length, 12)
  assert.equal(originalMonths.at(-1), months2027[0])
  assert.equal(metricKey(months2027[0].key), 'month:2027-01:scorecard')
})

test('Maya’s quarterly calendar and Ben’s working days drive annual targets', () => {
  const targets = months2027.map(month => monthlyTargets(month.key, {}))
  for (let i = 0; i < 12; i += 3) {
    for (const page of ['mayaLinkedIn', 'mayaFacebook']) {
      assert.equal(targets.slice(i, i + 3).reduce((total, month) => total + month[page], 0), 25)
    }
  }
  assert.equal(targets[0].benResearched, 400)
  assert.equal(targets[2].benResearched, 420)
  assert.equal(monthlyTargets('2026-12', {}).benResearched, undefined)
  assert.equal(monthlyTargets('2026-12', { benDays: 2 }).benResearched, 40)
  assert.equal(monthlyTargets('2027-01', { benDays: 0 }).benResearched, 0)
  assert.equal(monthlyTargets('2027-01', { benDays: '' }).benResearched, 400)
  const progress = planProgress(months2027, {}, {}, {})
  assert.deepEqual(progress.slice(0, 5).map(row => row.target), [200, 12, 12, 12, 5060])
  assert.ok(progress.every(row => row.value === ''))
})

test('includes only confirmed activity, preserves the raw entries and keeps missing results distinct from zero', () => {
  const raw = Object.freeze({
    contacts: 6, benContacts: 77, followUps: 0, benFollowUps: 88, conversations: 1,
    mayaConversations: 2, benConversations: 1, mayaLinkedIn: 4, mayaFacebook: 3,
    benResearched: 100, benDrafts: 9, mayaDrafts: 7, mayaEnquiries: 5, targets: 52,
  })
  const activity = { contacts: 4, followUps: 2 }
  const totals = teamMetrics(raw, activity)
  assert.equal(totals.contacts, 10)
  assert.equal(totals.followUps, 2)
  assert.equal(totals.conversations, 2)
  assert.equal(totals.mayaPosts, 7)
  assert.equal(totals.targets, 52)
  assert.deepEqual(teamMetrics(raw, activity), totals)
  assert.equal(raw.benContacts, 77)
  assert.equal(teamMetrics({ benContacts: 20 }, { contacts: 0, followUps: 0 }).contacts, 0)
  assert.equal(teamMetrics(raw, null).contacts, '')
  assert.equal(teamMetrics(raw, null).followUps, '')
  assert.equal(teamMetrics(raw, null).conversations, 2)
  assert.equal(teamMetrics({ mayaConversations: 5 }).conversations, '')
  assert.equal(teamMetrics({ benContacts: '', benDrafts: 5 }).contacts, '')
  assert.equal(teamMetrics({ mayaEnquiries: 5 }).conversations, '')
  assert.equal(teamMetrics({ contacts: 17 }).contacts, 17)
})

test('counts January once, includes only the selected period and honours reduced pilot days', () => {
  const state = {
    [metricKey('2026-12')]: { metrics: { contacts: 5, mayaLinkedIn: 2 } },
    [metricKey('2027-01')]: { metrics: { contacts: 2, benContacts: 10, mayaLinkedIn: 4, benDays: 10 } },
    [metricKey('2027-02')]: { metrics: { followUps: 1, mayaFacebook: 6 } },
  }
  const counts = { '2026-12': 1, '2027-01': 4, '2027-02': 12 }
  const outreach = {
    '2026-12': { contacts: 0, followUps: 1 },
    '2027-01': { contacts: 3, followUps: 2 },
    '2027-02': { contacts: 2, followUps: 4 },
  }
  const annual = planProgress(months2027, state, counts, outreach)
  const original = planProgress(originalMonths, state, counts, outreach)
  assert.equal(annual.find(row => row.label === 'First contacts').value, 7)
  assert.equal(original.find(row => row.label === 'First contacts').value, 10)
  assert.equal(annual.find(row => row.label === 'Follow-ups').value, 7)
  assert.equal(original.find(row => row.label === 'Follow-ups').value, 3)
  const unavailable = planProgress(months2027, state, counts, { ...outreach, '2027-01': null })
  assert.equal(unavailable.find(row => row.label === 'First contacts').value, '')
  assert.equal(unavailable.find(row => row.label === 'Follow-ups').value, '')
  assert.equal(annual.find(row => row.label === '#ben companies added').value, 16)
  assert.equal(original.find(row => row.label === '#ben companies added').value, 5)
  assert.equal(annual.find(row => row.label.includes('researched')).target, 4860)
  assert.equal(annual.find(row => row.label.includes('posts')).value, 10)
  assert.equal(original.find(row => row.label.includes('posts')).target, '')
})
