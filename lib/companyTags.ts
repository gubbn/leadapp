import type { SupabaseClient } from '@supabase/supabase-js'

export const customerCompanyTags = ['#customer'] as const
export const customerCompanyFilter = `relationship_status.in.(customer,won),tags.cs.{${customerCompanyTags.join(',')}}`
const internalCompanyTag = '#internal-company'
export const warrantyCompanyFilter = `${customerCompanyFilter},tags.cs.{${internalCompanyTag}}`
export const internalItTeamCompanyTag = '#internal-it'
const customerTagCleanupKey = 'company-customer-tag-cleanup-v1'

export function normaliseCompanyTag(value: string) {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return cleaned ? `#${cleaned}` : ''
}

export function parseCompanyTags(value: string) {
  return Array.from(
    new Set(
      value
        .split(/[\s,]+/)
        .map(normaliseCompanyTag)
        .filter(Boolean),
    ),
  ).sort()
}

export function readCompanyTags(value: unknown) {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(
        value
          .filter((tag): tag is string => typeof tag === 'string')
          .map(normaliseCompanyTag)
          .filter(Boolean),
      ),
    ).sort()
  }

  return typeof value === 'string' ? parseCompanyTags(value) : []
}

export function companyTagsToInput(value: unknown) {
  return readCompanyTags(value).join(' ')
}

export function hasCustomerCompanyTag(value: unknown) {
  const tags = readCompanyTags(value)
  return customerCompanyTags.some((tag) => tags.includes(tag))
}

export function hasAnyCompanyTag(value: unknown, selectedTags: string[]) {
  if (!selectedTags.length) return false
  const tags = new Set(readCompanyTags(value))
  return selectedTags.some((tag) => tags.has(normaliseCompanyTag(tag)))
}

export function hasInternalItTeamTag(value: unknown) {
  return readCompanyTags(value).includes(internalItTeamCompanyTag)
}

export function setInternalItTeamTag(value: unknown, enabled: boolean) {
  return setCompanyTag(value, internalItTeamCompanyTag, enabled)
}

export function hasInternalCompanyTag(value: unknown) {
  return readCompanyTags(value).includes(internalCompanyTag)
}

export function setInternalCompanyTag(value: unknown, enabled: boolean) {
  return setCompanyTag(value, internalCompanyTag, enabled)
}

// The same database permission controls the editor, direct reads and writes.
export async function canManageInternalCompanies(client: SupabaseClient) {
  const { data, error } = await client.rpc('can_manage_internal_companies')
  return !error && data === true
}

export function confirmCompanyVisibilityChange(current: unknown, next: string) {
  if (!hasInternalCompanyTag(current) || hasInternalCompanyTag(next)) return true
  return window.confirm('Make this company and its linked records visible to standard users? Internal items will stay private and their reminders will stop.')
}

function setCompanyTag(value: unknown, tag: string, enabled: boolean) {
  const tags = readCompanyTags(value).filter((current) => current !== tag)
  return enabled ? [...tags, tag].sort() : tags
}

export async function removeExistingCustomerTagsOnce(client: SupabaseClient) {
  if (typeof window !== 'undefined' && window.localStorage.getItem(customerTagCleanupKey) === 'complete') return 0

  const { data, error } = await client
    .from('companies')
    .select('id,tags')
    .contains('tags', ['#customer'])
  if (error) throw error

  for (const company of data ?? []) {
    const tags = readCompanyTags(company.tags).filter((tag) => tag !== '#customer')
    const result = await client
      .from('companies')
      .update({ tags })
      .eq('id', company.id)
      .select('id')
      .single()
    if (result.error) throw result.error
  }

  const verification = await client
    .from('companies')
    .select('id', { count: 'exact', head: true })
    .contains('tags', ['#customer'])
  if (verification.error) throw verification.error
  if (verification.count) throw new Error(`${verification.count} customer tags could not be removed.`)

  if (typeof window !== 'undefined') window.localStorage.setItem(customerTagCleanupKey, 'complete')
  return data?.length ?? 0
}
