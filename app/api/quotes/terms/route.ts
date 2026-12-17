import { quoteAccount } from '@/lib/priceAccess'
import { termsFields, termsSnapshot } from '@/lib/quoteBuilder'
import { getTerms, saveTerms } from '@/lib/quoteTermsServer'

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function GET() {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  if (!account.canBuild) return reply({ error: 'Quote access required.' }, 403)
  try {
    return reply({ variants: await getTerms(), canManage: account.canManageTerms })
  } catch {
    return reply({ error: 'Could not load the shared terms. Please retry.' }, 503)
  }
}

export async function POST(request: Request) {
  return save(request, false)
}

export async function PATCH(request: Request) {
  return save(request, true)
}

async function save(request: Request, editing: boolean) {
  const account = await quoteAccount()
  if (!account) return reply({ error: 'Sign in first.' }, 401)
  if (!account.canBuild || !account.canManageTerms) return reply({ error: 'Compass administrator access required.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Invalid terms request.' }, 400)
  const text = await request.text()
  if (text.length > 310000) return reply({ error: 'Request too large.' }, 413)
  let body
  try { body = JSON.parse(text) } catch { return reply({ error: 'Invalid JSON.' }, 400) }
  const fields = termsFields(body?.name, body?.body)
  if (!fields) return reply({ error: 'Enter a name up to 100 characters and wording up to 50,000 characters.' }, 400)
  const current = editing ? termsSnapshot(body) : undefined
  if (editing && !current) return reply({ error: 'Check the variant and revision.' }, 400)
  try {
    const variant = await saveTerms(fields, account.userId, current)
    if (variant === 'duplicate') return reply({ error: 'A variant with this name already exists.' }, 409)
    if (variant === 'conflict') return reply({ error: 'These terms have changed. Close the editor and refresh the variants before editing.' }, 409)
    return reply({ variant }, editing ? 200 : 201)
  } catch {
    return reply({ error: 'Could not save the terms. Please retry.' }, 503)
  }
}
