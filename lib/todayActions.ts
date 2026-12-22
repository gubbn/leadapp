import type { SupabaseClient } from '@supabase/supabase-js'
import { hasInternalCompanyTag } from './companyTags'
import { normalizeDealStage } from './crm'
import { daysSinceQuoteAction, isMissingQuoteActionColumns, OPEN_QUOTE_STATUSES, QUOTE_ACTION_COLUMNS, type QuoteActionDates } from './quoteActions'

export type Company = {
  id: string
  company_name: string
  tags?: string[]
  prospecting_status?: 'research' | 'qualified' | 'nurture' | 'disqualified'
  relationship_status?: string | null
  customer_contract_end?: string | null
}
export type Deal = {
  id: string
  name: string
  stage: string
  annual_value: number | null
  next_action: string | null
  next_action_due: string | null
  updated_at: string
  companies: Company | Company[] | null
}
export type Task = {
  id: string
  title: string
  due_date: string | null
  priority: string
  status: string
  company_id: string | null
  companies: Company | Company[] | null
  deals: { id: string; name: string } | { id: string; name: string }[] | null
}
export type Contact = {
  id: string
  first_name: string | null
  last_name: string | null
  next_contact_opportunity: string | null
  companies: Company | Company[] | null
}
export type Quote = QuoteActionDates & {
  id: string
  deal_id?: string | null
  quote_number: string
  chase_due_date: string
  status: string
  companies: Company | Company[] | null
}
export type NextAction = {
  id: string
  title: string
  detail: string
  dueDate: string | null
  daysSinceLastAction?: number
  href: string
  kind: 'task' | 'opportunity' | 'contact' | 'customer' | 'quote'
  task?: Task
  deal?: Deal
}

async function loadOpenQuotes(client: SupabaseClient, companyColumns: string) {
  const baseColumns = 'id,quote_number,issued_on,chase_due_date,status,companies(' + companyColumns + ')'
  const optionalColumns = new Set(['deal_id', QUOTE_ACTION_COLUMNS])
  while (true) {
    const result = await client.from('quotes').select([baseColumns, ...optionalColumns].join(','))
      .in('status', OPEN_QUOTE_STATUSES).order('chase_due_date')
      .overrideTypes<Quote[], { merge: false }>()
    if (isMissingQuoteActionColumns(result.error) && optionalColumns.delete(QUOTE_ACTION_COLUMNS)) continue
    if (result.error?.code === '42703' && result.error.message.includes('deal_id') && optionalColumns.delete('deal_id')) continue
    return result
  }
}

type TodayQueue = { companies: Company[]; contacts: Contact[]; tasks: Task[]; deals: Deal[]; quotes: Quote[] }
type TaskLink = { companies?: { tags: string[] } | null }
type QueueTask = Omit<Task, 'deals'> & {
  contacts?: TaskLink | null
  deals: (TaskLink & { id: string; name: string }) | null
}

export async function loadTodayQueue(client: SupabaseClient, audience: 'workspace' | 'shared-digest' = 'workspace') {
  // The shared email uses service_role. Check each linked company before
  // deduplication, including tasks linked only through a deal or contact.
  const shared = audience === 'shared-digest'
  const fields = shared ? 'id,company_name,tags' : 'id,company_name'
  const company = 'companies(' + fields + ')'
  const taskLinks = shared ? 'deals(id,name,companies(tags)),contacts(companies(tags))' : 'deals(id,name)'
  const [companies, contacts, tasks, deals, quotes] = await Promise.all([
    client.from('companies').select(fields + ',prospecting_status,relationship_status,customer_contract_end').order('company_name').returns<Company[]>(),
    client.from('contacts').select('id,first_name,last_name,next_contact_opportunity,' + company).eq('is_active', true).returns<Contact[]>(),
    client.from('crm_tasks').select('id,title,due_date,priority,status,company_id,' + company + ',' + taskLinks)
      .in('status', ['open', 'in_progress']).order('due_date', { nullsFirst: false }).returns<QueueTask[]>(),
    client.from('deals').select('id,name,stage,annual_value,next_action,next_action_due,updated_at,' + company)
      .not('stage', 'in', '("won","lost","abandoned")').order('updated_at', { ascending: false }).returns<Deal[]>(),
    loadOpenQuotes(client, fields),
  ])

  const visible = (row: { companies: Company | Company[] | null }) =>
    !shared || !hasInternalCompanyTag(firstCompany(row.companies)?.tags)
  return {
    companies: dedupeCompanies((companies.data ?? []).filter(c => !shared || !hasInternalCompanyTag(c.tags))),
    contacts: dedupeContacts((contacts.data ?? []).filter(visible)),
    tasks: (tasks.data ?? []).filter(row => visible(row) && (!shared ||
      (!hasInternalCompanyTag(row.contacts?.companies?.tags) && !hasInternalCompanyTag(row.deals?.companies?.tags)))),
    deals: (deals.data ?? []).filter(visible),
    quotes: (quotes.data ?? []).filter(visible),
    error: [companies.error, contacts.error, tasks.error, deals.error, quotes.error].find(Boolean) ?? null,
  }
}

export function dueTodayQuotes(quotes: Quote[], today: string) {
  return quotes.filter((quote) => quote.chase_due_date <= today)
}

export function buildTodayActions({ companies, contacts, tasks, deals, quotes }: TodayQueue, quoteDate: string, now = Date.now()): NextAction[] {
  const nurtureCutoff = now - 10 * 86_400_000
  const visibleDeals = deals.filter((deal) =>
    normalizeDealStage(deal.stage) !== 'nurture' || new Date(deal.updated_at).getTime() <= nurtureCutoff,
  )
  const dueQuotes = dueTodayQuotes(quotes, quoteDate)
  const quotedDealIds = new Set(dueQuotes.map((quote) => quote.deal_id).filter(Boolean))
  const datedTasks = tasks.filter((task) => {
    const taskDeal = Array.isArray(task.deals) ? task.deals[0] : task.deals
    return !taskDeal?.id || !quotedDealIds.has(taskDeal.id)
  }).map((task) => ({
    id: `task-${task.id}`,
    title: task.title,
    detail: companyName(task.companies),
    dueDate: task.due_date,
    href: '#tasks',
    kind: 'task' as const,
    task,
  }))
  const datedDeals = visibleDeals.flatMap((deal) => {
    if (quotedDealIds.has(deal.id)) return []
    const stage = normalizeDealStage(deal.stage)
    if (stage === 'nurture') return [{
      id: `deal-${deal.id}`,
      title: `Continue nurturing: ${deal.name}`,
      detail: `${companyName(deal.companies)} · no update for 10 days`,
      dueDate: addDays(deal.updated_at.slice(0, 10), 10),
      href: `/sales/${deal.id}`,
      kind: 'opportunity' as const,
      deal,
    }]
    return deal.next_action_due ? [{
      id: `deal-${deal.id}`,
      title: deal.next_action || deal.name,
      detail: `${companyName(deal.companies)} · opportunity`,
      dueDate: deal.next_action_due,
      href: `/sales/${deal.id}`,
      kind: 'opportunity' as const,
      deal,
    }] : []
  })
  const customerDates = companies.flatMap((company) =>
    company.relationship_status === 'customer' && company.customer_contract_end ? [{
      id: `customer-${company.id}`,
      title: `Review ${company.company_name} contract`,
      detail: 'Customer contract end',
      dueDate: company.customer_contract_end,
      href: `/companies/${company.id}`,
      kind: 'customer' as const,
    }] : [],
  )
  const quoteChases = dueQuotes.map((quote) => ({
    id: `quote-${quote.id}`,
    title: `Follow up due · Quote ${quote.quote_number}`,
    detail: companyName(quote.companies),
    dueDate: quote.chase_due_date,
    daysSinceLastAction: daysSinceQuoteAction(quote, quoteDate),
    href: `/quotes/${quote.id}`,
    kind: 'quote' as const,
  }))
  const companiesWithUpdates = new Set([
    ...datedTasks.map((action) => companyIdentity(action.task.companies)),
    ...datedDeals.map((action) => companyIdentity(action.deal.companies)),
    ...companies
      .filter((company) => company.relationship_status === 'customer' && company.customer_contract_end)
      .map((company) => companyIdentityFromName(company.company_name)),
    ...dueQuotes.map((quote) => companyIdentity(quote.companies)),
  ].filter(Boolean))
  const datedContacts = contacts.flatMap((contact) => {
    if (!contact.next_contact_opportunity) return []
    const contactCompany = companyIdentity(contact.companies)
    if (contactCompany && companiesWithUpdates.has(contactCompany)) return []
    return [{
      id: `contact-${contact.id}`,
      title: `Follow up with ${contactName(contact)}`,
      detail: `${companyName(contact.companies)} · contact`,
      dueDate: contact.next_contact_opportunity,
      href: '/contacts',
      kind: 'contact' as const,
    }]
  })

  return [...datedTasks, ...datedDeals, ...datedContacts, ...customerDates, ...quoteChases]
    .sort((first, second) => (first.dueDate ?? '9999-12-31').localeCompare(second.dueDate ?? '9999-12-31'))
}

function firstCompany(value: Company | Company[] | null) { return Array.isArray(value) ? value[0] : value }
export function companyName(value: Company | Company[] | null) { return firstCompany(value)?.company_name ?? 'No company' }
function companyIdentity(value: Company | Company[] | null) { return companyIdentityFromName(firstCompany(value)?.company_name) }
function companyIdentityFromName(value: string | null | undefined) { return normaliseIdentity(value) }
function contactName(contact: Contact) { return `${contact.first_name ?? ''} ${contact.last_name ?? ''}`.trim() || 'contact' }
function normaliseIdentity(value: string | null | undefined) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(the|limited|ltd|plc|llp|incorporated|inc|company|co)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}
function dedupeCompanies(companies: Company[]) {
  const unique = new Map<string, Company>()
  for (const company of companies) {
    const key = normaliseIdentity(company.company_name) || company.id
    const existing = unique.get(key)
    if (!existing) unique.set(key, company)
    else unique.set(key, {
      ...existing,
      prospecting_status: existing.prospecting_status ?? company.prospecting_status,
      relationship_status: existing.relationship_status ?? company.relationship_status,
      customer_contract_end: earliestDate(existing.customer_contract_end, company.customer_contract_end),
    })
  }
  return [...unique.values()]
}
function dedupeContacts(contacts: Contact[]) {
  const unique = new Map<string, Contact>()
  for (const contact of contacts) {
    const company = firstCompany(contact.companies)
    const contactIdentity = [normaliseIdentity(contact.first_name), normaliseIdentity(contact.last_name)].filter(Boolean).join(' ')
    const key = contactIdentity ? `${contactIdentity}|${normaliseIdentity(company?.company_name)}` : contact.id
    const existing = unique.get(key)
    if (!existing) unique.set(key, contact)
    else if ((!existing.next_contact_opportunity && contact.next_contact_opportunity) || (contact.next_contact_opportunity && existing.next_contact_opportunity && contact.next_contact_opportunity < existing.next_contact_opportunity)) unique.set(key, contact)
  }
  return [...unique.values()]
}
function earliestDate(first: string | null | undefined, second: string | null | undefined) {
  if (!first) return second ?? null
  if (!second) return first
  return first < second ? first : second
}
export function addDays(dateValue: string, days: number) {
  const date = new Date(`${dateValue}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
