import { plans, type PlanKey } from './data'
import type { MonthOutreach, OutreachByMonth } from '@/lib/teamContacts'

export type Metrics = Record<string, number | ''>

export function metricKey(month: string) {
  return `month:${month}:scorecard`
}

export function selectPeriod(today: string, plan: string | null, requestedMonth: string | null) {
  const planKey: PlanKey = plan === 'original' || plan === 'annual'
    ? plan : today >= '2027-01' ? 'annual' : 'original'
  const { months, label } = plans[planKey]
  const month = months.find(item => item.key === requestedMonth)
    ?? months.find(item => item.key === today)
    ?? (today < months[0].key ? months[0] : months[months.length - 1])
  return { planKey, months, label, month }
}

// Regular company-page posts in the HQ 2027 schedule, excluding special posts.
const postsByMonth = [
  [8, 8], [8, 8], [9, 9], [9, 8], [8, 8], [8, 9],
  [8, 9], [8, 8], [9, 8], [8, 9], [8, 9], [9, 7],
]

// England and Wales closures in Ben's HQ working calendar.
const holidays = new Set([
  '2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29',
  '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28',
])

export function monthlyTargets(month: string, metrics: Metrics) {
  const date = new Date(month + '-01T00:00:00Z')
  const schedule = month.startsWith('2027-') ? postsByMonth[date.getUTCMonth()] : undefined
  let weekdays = 0
  while (date.toISOString().startsWith(month)) {
    const day = date.getUTCDay()
    if (day !== 0 && day !== 6 && !holidays.has(date.toISOString().slice(0, 10))) weekdays++
    date.setUTCDate(date.getUTCDate() + 1)
  }
  // December is a pilot. Only set a research target once the active days are known.
  const days = typeof metrics.benDays === 'number' ? metrics.benDays : schedule ? weekdays : undefined
  return {
    weekdays,
    benDays: days,
    benResearched: days === undefined ? undefined : days * 20,
    mayaLinkedIn: schedule?.[0],
    mayaFacebook: schedule?.[1],
    mayaPosts: schedule ? schedule[0] + schedule[1] : undefined,
    mayaBlogs: schedule ? 1 : undefined,
    mayaNewsletters: schedule ? 1 : undefined,
    mayaPacks: schedule ? 1 : undefined,
  }
}

// Keep the original manual fields intact. Only sum separate, completed work
// at display time. An empty month remains unmeasured even after aggregation.
export function sumRecorded(values: (number | '' | undefined)[]) {
  const recorded = values.filter(value => typeof value === 'number')
  return recorded.length ? recorded.reduce((sum, value) => sum + value, 0) : ''
}

// null marks a tracked month whose activity couldn't be read. Months outside
// the tracking period keep their manual totals. Never add old agent entries
// to a CRM count, or persist these calculated values into the scorecard.
export function teamMetrics(metrics: Metrics, outreach?: MonthOutreach | null): Metrics {
  return {
    ...metrics,
    contacts: outreach === null ? '' : sumRecorded([metrics.contacts, outreach?.contacts]),
    followUps: outreach === null ? '' : sumRecorded([metrics.followUps, outreach?.followUps]),
    conversations: sumRecorded([metrics.conversations, metrics.benConversations]),
    mayaPosts: sumRecorded([metrics.mayaLinkedIn, metrics.mayaFacebook]),
  }
}

export const teamFields = [
  { key: 'contacts', label: 'First contacts' },
  { key: 'followUps', label: 'Follow-ups' },
  { key: 'conversations', label: 'Meaningful conversations' },
] as const

export function isTeamField(month: string, key: string) {
  return month >= '2026-12' && teamFields.some(field => field.key === key)
}

export function planProgress(months: { key: string }[], state: Record<string, { metrics?: Metrics }>, counts: Record<string, number>, outreach: OutreachByMonth) {
  const missingOutreach = months.some(({ key }) => outreach[key] === null)
  const rows = months.map(({ key }) => {
    const metrics = state[metricKey(key)]?.metrics ?? {}
    return { metrics: teamMetrics(metrics, outreach[key]), targets: monthlyTargets(key, metrics), leads: counts[key] }
  })
  const measures = [
    ['mayaPosts', 'Maya · regular posts'],
    ['mayaBlogs', 'Blogs published'],
    ['mayaNewsletters', 'Newsletters sent'],
    ['mayaPacks', 'Networking packs delivered'],
    ['benResearched', 'Ben · businesses researched'],
  ] as const
  return [
    ...measures.map(([key, label]) => ({
      label,
      value: sumRecorded(rows.map(row => row.metrics[key])),
      // Only show a plan-wide target when all months have a quota.
      target: rows.every(row => row.targets[key] !== undefined)
        ? sumRecorded(rows.map(row => row.targets[key])) : '',
    })),
    { label: '#ben companies added', value: sumRecorded(rows.map(row => row.leads)) },
    { label: 'Maya · enquiries', value: sumRecorded(rows.map(row => row.metrics.mayaEnquiries)) },
    { label: 'Ben · meetings held', value: sumRecorded(rows.map(row => row.metrics.benHeld)) },
    ...teamFields.map(({ key, label }) => ({
      label,
      value: missingOutreach && key !== 'conversations' ? '' : sumRecorded(rows.map(row => row.metrics[key])),
    })),
  ]
}
