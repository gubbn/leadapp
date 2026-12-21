import type { SupabaseClient } from '@supabase/supabase-js'
import { uuid } from '@/lib/authPolicy'
import type { NewQuote } from '@/lib/quoteActions'

// Verify relationships with the signed-in user's database permissions before privileged inserts.
export async function quoteIssueError(db: SupabaseClient, quote: NewQuote) {
  const validValue = (n: unknown) => typeof n === 'number' && n >= 0 && n < 1e10 && Number(n.toFixed(2)) === n
  if (!uuid(quote?.company_id) || !uuid(quote.contact_id) || (quote.deal_id != null && !uuid(quote.deal_id)) ||
      typeof quote.quote_number !== 'string' || !quote.quote_number.trim() || quote.quote_number.length > 100 ||
      typeof quote.issued_on !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(quote.issued_on) || !Number.isFinite(Date.parse(quote.issued_on)) ||
      !validValue(quote.one_off_value) || !validValue(quote.subscription_value) ||
      (quote.notes != null && typeof quote.notes !== 'string')) return 'Check the quote details.'

  const [contact, deal] = await Promise.all([
    db.from('contacts').select('id').eq('id', quote.contact_id).eq('company_id', quote.company_id).eq('is_active', true).maybeSingle(),
    quote.deal_id ? db.from('deals').select('id').eq('id', quote.deal_id).eq('company_id', quote.company_id).maybeSingle() : null,
  ])
  if (contact.error || deal?.error) return 'Could not verify this contact and opportunity.'
  if (!contact.data || (deal && !deal.data)) return 'Check the contact and opportunity for this customer.'
  return ''
}
