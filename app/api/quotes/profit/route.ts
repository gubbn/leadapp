import { uuid } from '@/lib/authPolicy'
import { addBusinessDays, duplicateQuote, parseProfit, profitError, type QuoteProfits } from '@/lib/quoteActions'
import { createSupabaseAdminClient } from '@/lib/supabaseAdmin'
import { getSettingsAccount } from '@/lib/userSettingsServer'

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

const unavailable = () => reply({ error: 'Profit tracking is unavailable. Check docs/quote-tracking.sql and the server database configuration.' }, 503)

async function access() {
  const account = await getSettingsAccount()
  if (!account) return reply({ error: 'Sign in again.' }, 401)
  if (account.direct?.administrator !== true) return reply({ error: 'Compass administrator access required.' }, 403)
  const admin = createSupabaseAdminClient()
  if (!admin) return unavailable()
  return { admin, db: account.supabase, actor: account.user.id }
}

export async function GET(request: Request) {
  const context = await access()
  if (context instanceof Response) return context
  const { admin, db } = context
  const id = new URL(request.url).searchParams.get('id')
  if (id !== null && !uuid(id)) return reply({ error: 'Invalid quote.' }, 400)

  // Only read profits for quotes visible under the administrator's own policies.
  const amounts: QuoteProfits = {}
  let after = ''
  for (;;) {
    let query = db.from('quotes').select('id').order('id').limit(100)
    if (id) query = query.eq('id', id)
    if (after) query = query.gt('id', after)
    const { data: rows, error } = await query
    if (error) return unavailable()
    if (!rows.length) break
    const profits = await admin.from('quote_profits').select('quote_id,amount').in('quote_id', rows.map(row => row.id))
    if (profits.error) return unavailable()
    for (const row of profits.data) amounts[row.quote_id] = Number(row.amount)
    if (rows.length < 100) break
    after = rows[rows.length - 1].id
  }
  return reply({ amounts })
}

export async function POST(request: Request) {
  return save(request, true)
}

export async function PATCH(request: Request) {
  return save(request, false)
}

async function save(request: Request, creating: boolean) {
  const context = await access()
  if (context instanceof Response) return context
  const { admin, db, actor } = context
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
      request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Invalid profit request.' }, 400)
  const text = await request.text()
  if (text.length > (creating ? 500000 : 1024)) return reply({ error: 'Request too large.' }, 413)
  let body
  try { body = JSON.parse(text) } catch { return reply({ error: 'Invalid JSON.' }, 400) }
  const amount = parseProfit(body?.profit)
  if (amount === undefined || (creating && amount === null)) return reply({ error: profitError }, 400)

  if (creating) {
    const quote = body.quote
    const validValue = (n: unknown) => typeof n === 'number' && n >= 0 && n < 1e10 && Number(n.toFixed(2)) === n
    if (!uuid(quote?.company_id) || !uuid(quote.contact_id) || (quote.deal_id != null && !uuid(quote.deal_id)) ||
        typeof quote.quote_number !== 'string' || !quote.quote_number.trim() || quote.quote_number.length > 100 ||
        typeof quote.issued_on !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(quote.issued_on) || !Number.isFinite(Date.parse(quote.issued_on)) ||
        !validValue(quote.one_off_value) || !validValue(quote.subscription_value) ||
        (quote.notes != null && typeof quote.notes !== 'string')) return reply({ error: 'Check the quote details.' }, 400)

    const [contact, deal] = await Promise.all([
      db.from('contacts').select('id').eq('id', quote.contact_id).eq('company_id', quote.company_id).eq('is_active', true).maybeSingle(),
      quote.deal_id ? db.from('deals').select('id').eq('id', quote.deal_id).eq('company_id', quote.company_id).maybeSingle() : null,
    ])
    if (contact.error || deal?.error) return unavailable()
    if (!contact.data || (deal && !deal.data)) return reply({ error: 'Check the contact and opportunity for this customer.' }, 400)
    const { data, error } = await admin.rpc('record_quote_with_profit', {
      p_quote: { ...quote, chase_due_date: addBusinessDays(quote.issued_on, 5) }, p_amount: amount, p_actor: actor,
    })
    if (error?.code === '23505') return reply({ error: duplicateQuote }, 409)
    if (error || !data) return unavailable()
    return reply({ id: data }, 201)
  }

  const id = uuid(body.id)
  if (!id) return reply({ error: 'Invalid quote.' }, 400)
  const visible = await db.from('quotes').select('id').eq('id', id).maybeSingle()
  if (visible.error) return unavailable()
  if (!visible.data) return reply({ error: 'Quote not found.' }, 404)
  const table = admin.from('quote_profits')
  const { error } = amount === null
    ? await table.delete().eq('quote_id', id)
    : await table.upsert({ quote_id: id, amount, updated_by: actor, updated_at: new Date().toISOString() })
  if (error) return unavailable()
  return reply({ amount })
}
