export const OPEN_QUOTE_STATUSES = ['issued', 'chased'] as const
export const QUOTE_ACTION_COLUMNS = 'follow_up_sent_on,last_chased_on'
export const QUOTE_ACTION_SETUP = 'Apply docs/quote-follow-up.sql in Supabase to enable quote follow-up tracking.'

export type QuoteActionDates = {
  issued_on: string
  follow_up_sent_on?: string | null
  last_chased_on?: string | null
}

const londonDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function quoteToday(now = new Date()) {
  return londonDate.format(now)
}

export function isOpenQuote(status: string) {
  return OPEN_QUOTE_STATUSES.some((openStatus) => openStatus === status)
}

export function appendLossReason(notes: string | null, reason: string, today = quoteToday()) {
  const text = reason.trim()
  if (!text) return notes
  const entry = `Lost on ${today.split('-').reverse().join('/')} — ${text}`
  return notes?.trim() ? notes.trimEnd() + '\n\n' + entry : entry
}

// Issued references take precedence over personal drafts. References arrive
// newest first, but a backdated or manually entered number mustn't rewind a run.
export function nextQuoteNumber(references: string[]) {
  let code = ''
  let highest = BigInt(-1)
  let width = 3
  for (const reference of references) {
    const match = /^(.*\D)(\d+)$/.exec(reference.trim())
    if (!match) continue
    const [, prefix, digits] = match
    if (!code) code = prefix
    if (prefix !== code) continue
    const number = BigInt(digits)
    if (number > highest) {
      highest = number
      width = Math.max(3, digits.length)
    }
  }
  if (!code) return ''
  const next = code + String(highest + BigInt(1)).padStart(width, '0')
  return next.length <= 100 ? next : ''
}

export const duplicateQuote = 'That quote number has already been used. Check the next number or enter a different code.'

export type NewQuote = {
  company_id: string
  contact_id: string
  deal_id?: string
  quote_number: string
  issued_on: string
  chase_due_date: string
  one_off_value: number
  subscription_value: number
  notes: string | null
}

export type QuoteProfits = Record<string, number | null>
export const profitError = 'Enter a profit in pounds with up to two decimal places, or leave it blank.'

// The saved forecast covers the one-off charges and one month of subscriptions, ex VAT.
export function firstBillValue(quote: { one_off_value: number | null; subscription_value: number | null }) {
  return (Math.round(Number(quote.one_off_value) * 100) + Math.round(Number(quote.subscription_value) * 100)) / 100
}

const marginFormat = new Intl.NumberFormat('en-GB', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })

// Both amounts must use the same units (pounds in the register, pence in the builder).
export function formatProfitMargin(profit: number | null | undefined, sales: number | null) {
  if (profit == null || !Number.isFinite(profit) || sales == null || !Number.isFinite(sales) || sales <= 0) return '—'
  return marginFormat.format(profit / sales)
}

// Blank means unknown. A real zero or a projected loss is meaningful.
export function parseProfit(input: unknown) {
  if (typeof input !== 'string') return undefined
  const value = input.trim()
  if (!value) return null
  if (!/^-?(?:\d{1,10}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return undefined
  return Number(value)
}

export function profitTotals(quotes: { id: string; status: string }[], amounts: QuoteProfits) {
  let forecast = 0
  let won = 0
  let missing = 0
  for (const { id, status } of quotes) {
    if (!isOpenQuote(status) && status !== 'won') continue
    if (amounts[id] == null) {
      missing++
      continue
    }
    const pennies = Math.round(amounts[id] * 100)
    if (status === 'won') won += pennies
    else forecast += pennies
  }
  return { forecast: forecast / 100, won: won / 100, missing }
}

export function isMissingQuoteActionColumns(error: { code: string; message: string } | null) {
  return error?.code === '42703' && QUOTE_ACTION_COLUMNS.split(',').some((column) => error.message.includes(column))
}

export function addBusinessDays(date: string, days: number) {
  const result = new Date(`${date}T12:00:00Z`)
  let added = 0
  while (added < days) {
    result.setUTCDate(result.getUTCDate() + 1)
    if (result.getUTCDay() !== 0 && result.getUTCDay() !== 6) added += 1
  }
  return result.toISOString().slice(0, 10)
}

export function quoteFollowUpUpdate(checked: boolean, now = new Date()) {
  const sentOn = quoteToday(now)
  const chaseDate = new Date(`${sentOn}T12:00:00Z`)
  chaseDate.setUTCDate(chaseDate.getUTCDate() + 7)
  return {
    follow_up_sent_on: checked ? sentOn : null,
    ...(checked ? { chase_due_date: chaseDate.toISOString().slice(0, 10) } : {}),
    updated_at: now.toISOString(),
  }
}

export function daysSinceQuoteAction(quote: QuoteActionDates, today: string) {
  const lastAction = [quote.issued_on, quote.follow_up_sent_on ?? '', quote.last_chased_on ?? ''].sort().at(-1)
  const dateValue = (date: string) => Date.parse(`${date}T12:00:00Z`)
  return Math.max(0, Math.round((dateValue(today) - dateValue(lastAction ?? quote.issued_on)) / 86_400_000))
}
