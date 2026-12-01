import { formatShortDate } from './crm'
import { CUSTOMER_LOOKAHEAD_DAYS, MAINTENANCE_FREQUENCIES, maintenanceStatusLabel, type MaintenanceVisit } from './maintenanceVisits'
import { WARRANTY_STATUS_LABELS, warrantyToday, type WarrantyStatus } from './warrantyImportHelpers'
import type { DigestCadence } from './userSettings'

export type CustomerDigestItems = {
  warranties: {
    customer_name: string
    product_name: string
    expiry_date: string
    action_status: WarrantyStatus | null
  }[]
  visits: (Pick<MaintenanceVisit, 'company_id' | 'frequency' | 'details' | 'planned'> & { company_name: string; visit_date: string })[]
}

const londonHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' })

export function customerDigestDate(now = new Date()) {
  return londonHour.format(now) === '09' ? warrantyToday(now) : null
}

type DigestRow = { customer: string; details: string; date: string; status: string; href?: string }

export function buildCustomerDigest({ warranties, visits }: CustomerDigestItems, start: string, end: string, cadence: DigestCadence, appUrl?: URL, test = false) {
  const title = `Compass ${cadence} digest`
  const warrantyRows: DigestRow[] = warranties.map((warranty) => ({
    customer: warranty.customer_name,
    details: warranty.product_name,
    date: warranty.expiry_date,
    status: WARRANTY_STATUS_LABELS[warranty.action_status ?? 'not_started'] ?? WARRANTY_STATUS_LABELS.not_started,
  }))
  const visitRows: DigestRow[] = visits.map((visit) => ({
    customer: visit.company_name,
    details: [visit.frequency ? MAINTENANCE_FREQUENCIES[visit.frequency] : null, visit.details].filter(Boolean).join(' · ') || 'Maintenance visit',
    date: visit.visit_date,
    status: maintenanceStatusLabel(visit.planned),
    href: appUrl && new URL(`/companies/${encodeURIComponent(visit.company_id)}#maintenance-visits`, appUrl).href,
  }))

  return {
    subject: `${test ? '[Test] ' : ''}${title} | ${formatShortDate(start)}`,
    html: `<div style="font-family:Arial,sans-serif;color:#292524">
      <h1 style="font-size:24px">${title}</h1>
      ${test ? '<p>This is a test email from your Compass settings.</p>' : ''}
      <p>In the next ${CUSTOMER_LOOKAHEAD_DAYS} days · ${formatShortDate(start)} to ${formatShortDate(end)}</p>
      <h2 style="font-size:18px">Expiring warranties</h2>
      ${digestTable(warrantyRows, 'Product', 'Expiry date', 'No warranties expire in this period.')}
      <h2 style="font-size:18px">Upcoming maintenance visits</h2>
      ${digestTable(visitRows, 'Visit', 'Visit date', 'No maintenance visits are due in this period.')}
    </div>`,
  }
}

function digestTable(rows: DigestRow[], detailHeading: string, dateHeading: string, emptyMessage: string) {
  if (!rows.length) return `<p>${emptyMessage}</p>`
  const cellStyle = 'padding:8px;border-bottom:1px solid #e7e5e4;text-align:left'
  const headings = ['Customer', detailHeading, dateHeading, 'Status']
    .map((heading) => `<th scope="col" style="${cellStyle}">${heading}</th>`).join('')
  const body = rows.map((row) => {
    const customer = row.href ? `<a href="${escapeHtml(row.href)}">${escapeHtml(row.customer)}</a>` : escapeHtml(row.customer)
    const cells = [customer, escapeHtml(row.details), formatShortDate(row.date), escapeHtml(row.status)]
    return `<tr>${cells.map((cell) => `<td style="${cellStyle}">${cell}</td>`).join('')}</tr>`
  }).join('')
  return `<table style="border-collapse:collapse"><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table>`
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}
