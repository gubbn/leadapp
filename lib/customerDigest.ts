import { formatShortDate } from './crm'
import { CUSTOMER_LOOKAHEAD_DAYS, MAINTENANCE_FREQUENCIES, maintenanceStatusLabel, type MaintenanceVisit } from './maintenanceVisits'
import { addDays, companyName, dueTodayQuotes, type NextAction, type Quote } from './todayActions'
import { NO_WARRANTY_CUSTOMER, WARRANTY_STATUS_LABELS, warrantyWeekEnd, type WarrantyStatus } from './warrantyImportHelpers'
import type { DigestCadence } from './userSettings'
import type { ProductExpiry } from './productExpiries'

export type CustomerDigestReport = {
  warranties: {
    customer_name: string | null
    product_name: string
    expiry_date: string
    action_status: WarrantyStatus | null
  }[]
  visits: (Pick<MaintenanceVisit, 'company_id' | 'frequency' | 'details' | 'planned' | 'planned_for'> & { company_name: string; visit_date: string })[]
}

export type CustomerDigestItems = CustomerDigestReport & { todayActions: NextAction[]; quotes: Quote[] }

type DigestRow = { label: string; details: string; date: string; status: string; href?: string }

export function digestWeek(today: string) {
  const end = warrantyWeekEnd(today)
  return { start: addDays(end, -6), end }
}

export function buildCustomerDigest(items: CustomerDigestItems, start: string, end: string, cadence: DigestCadence, appUrl?: URL,
  test = false, adminExpiries?: ProductExpiry[] | null) {
  const title = `Compass ${cadence} digest`
  const week = digestWeek(start)
  const warrantyRows: DigestRow[] = items.warranties.filter(({ expiry_date }) => expiry_date >= start).map((warranty) => ({
    label: warranty.customer_name ?? NO_WARRANTY_CUSTOMER,
    details: warranty.product_name,
    date: warranty.expiry_date,
    status: WARRANTY_STATUS_LABELS[warranty.action_status ?? 'not_started'] ?? WARRANTY_STATUS_LABELS.not_started,
  }))
  const visitRows = items.visits.map((visit) => ({
    label: visit.company_name,
    details: [
      visit.frequency ? MAINTENANCE_FREQUENCIES[visit.frequency] : null,
      visit.details,
      visit.planned_for && visit.planned_for !== visit.visit_date ? `Due ${formatShortDate(visit.visit_date)}` : null,
    ].filter(Boolean).join(' · ') || 'Maintenance visit',
    date: visit.planned_for ?? visit.visit_date,
    status: maintenanceStatusLabel(visit.planned),
    href: appUrl && new URL(`/companies/${encodeURIComponent(visit.company_id)}#maintenance-visits`, appUrl).href,
    planned: visit.planned,
  }))
  const thisWeekVisits = visitRows.filter(({ date }) => date >= week.start && date <= week.end)
  const expiring = adminExpiries?.filter(row => row.expiry_date >= start && row.expiry_date <= week.end).map(row => ({
    label: row.customer_name,
    details: row.product_name,
    date: row.expiry_date,
    status: row.expiry_date === start ? 'Ends today' : 'Ends this week',
    href: appUrl && new URL('/companies/' + encodeURIComponent(row.company_id) + '?item=' + encodeURIComponent(row.id) + '#revenue', appUrl).href,
  }))
  const productSection = adminExpiries === undefined ? '' :
    `<h2 style="font-size:18px">Products and subscriptions expiring this week</h2>
     ${expiring ? digestTable(expiring, 'Product or subscription', 'End date', 'No products or subscriptions expire this week.')
       : '<p>Product end dates could not be loaded. Check Today in Compass.</p>'}`
  const laterVisits = visitRows.filter(({ date }) => cadence === 'weekly' ? date > week.end : date >= start)
  const focus = cadence === 'weekly'
    ? `<h2 style="font-size:18px">Maintenance visits this week</h2>
       <p>${formatShortDate(week.start)} to ${formatShortDate(week.end)}</p>
       <h3 style="font-size:16px">Planned</h3>
       ${digestTable(thisWeekVisits.filter(({ planned }) => planned), 'Visit', 'Visit date', 'No planned visits this week.')}
       <h3 style="font-size:16px">Due to plan</h3>
       ${digestTable(thisWeekVisits.filter(({ planned }) => !planned), 'Visit', 'Visit date', 'No visits are waiting to be planned this week.')}
       ${productSection}
       ${todaySection(items.todayActions, start, week.end, 'Upcoming tasks from Today', appUrl)}`
    : `${todaySection(items.todayActions, start, start, 'Today items due today', appUrl)}${dailyQuotesSection(items.quotes, start, appUrl)}`

  return {
    subject: `${test ? '[Test] ' : ''}${title} | ${formatShortDate(start)}`,
    html: `<div style="font-family:Arial,sans-serif;color:#292524">
      <h1 style="font-size:24px">${title}</h1>
      ${test ? '<p>This is a test email from your Compass settings.</p>' : ''}
      ${focus}
      <h2 style="font-size:18px">Next ${CUSTOMER_LOOKAHEAD_DAYS} days</h2>
      <p>${formatShortDate(start)} to ${formatShortDate(end)}</p>
      <h2 style="font-size:18px">Expiring warranties</h2>
      ${digestTable(warrantyRows, 'Product', 'Expiry date', 'No warranties expire in this period.')}
      <h2 style="font-size:18px">${cadence === 'weekly' ? 'Maintenance visits after this week' : 'Upcoming maintenance visits'}</h2>
      ${digestTable(laterVisits, 'Visit', 'Visit date', 'No maintenance visits are due in this period.')}
    </div>`,
  }
}

function todaySection(actions: NextAction[], start: string, end: string, heading: string, appUrl?: URL) {
  const due = actions.filter((action) => action.dueDate && action.dueDate >= start && action.dueDate <= end)
  const rows = due.slice(0, 10).map((action) => ({
    label: action.title,
    details: action.detail,
    date: action.dueDate ?? '',
    status: action.task?.priority ?? action.kind,
    href: appUrl && new URL(action.href.startsWith('#') ? `/${action.href}` : action.href, appUrl).href,
  }))
  const todayLink = appUrl && new URL('/#tasks', appUrl).href
  const more = due.length > rows.length ? `<p>${due.length - rows.length} more due items.</p>` : ''
  return `<h2 style="font-size:18px">${heading}</h2>
    ${digestTable(rows, 'Details', 'Due date', 'No Today items are due in this period.', 'Next action', 'Priority or type')}
    ${more}${todayLink ? `<p><a href="${escapeHtml(todayLink)}">Open Today in Compass</a></p>` : ''}`
}

function dailyQuotesSection(quotes: Quote[], today: string, appUrl?: URL) {
  const expiryEnd = addDays(today, 7)
  const expiring = quotes.map((quote) => ({ quote, expiresOn: addDays(quote.issued_on, 14) }))
    .filter(({ expiresOn }) => expiresOn >= today && expiresOn <= expiryEnd)
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.quote.quote_number.localeCompare(b.quote.quote_number))
  const quoteRow = (quote: Quote, date: string, status: string): DigestRow => ({
    label: quote.quote_number,
    details: companyName(quote.companies),
    date,
    status,
    href: appUrl && new URL(`/quotes/${encodeURIComponent(quote.id)}`, appUrl).href,
  })
  const expiryRows = expiring.map(({ quote, expiresOn }) => quoteRow(quote, expiresOn, expiresOn === today ? 'Expires today' : 'Expiring soon'))
  const followUpRows = dueTodayQuotes(quotes, today).map((quote) => quoteRow(quote, quote.chase_due_date, quote.chase_due_date < today ? 'Overdue' : 'Due today'))

  return `<h2 style="font-size:18px">Quotes expiring in the next 7 days</h2>
    ${digestTable(expiryRows, 'Customer', 'Expiry date', 'No open quotes expire in this period.', 'Quote')}
    <h2 style="font-size:18px">Quotes needing follow-up</h2>
    ${digestTable(followUpRows, 'Customer', 'Follow-up due', 'No quote follow-ups are due.', 'Quote')}`
}

function digestTable(rows: DigestRow[], detailHeading: string, dateHeading: string, emptyMessage: string, firstHeading = 'Customer', statusHeading = 'Status') {
  if (!rows.length) return `<p>${emptyMessage}</p>`
  const cellStyle = 'padding:8px;border-bottom:1px solid #e7e5e4;text-align:left'
  const headings = [firstHeading, detailHeading, dateHeading, statusHeading]
    .map((heading) => `<th scope="col" style="${cellStyle}">${heading}</th>`).join('')
  const body = rows.map((row) => {
    const label = row.href ? `<a href="${escapeHtml(row.href)}">${escapeHtml(row.label)}</a>` : escapeHtml(row.label)
    const cells = [label, escapeHtml(row.details), formatShortDate(row.date), escapeHtml(row.status)]
    return `<tr>${cells.map((cell) => `<td style="${cellStyle}">${cell}</td>`).join('')}</tr>`
  }).join('')
  return `<table style="border-collapse:collapse"><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table>`
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}
