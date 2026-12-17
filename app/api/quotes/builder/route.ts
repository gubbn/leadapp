import { quoteAccount } from '@/lib/priceAccess'
import { sellingCatalogue } from '@/lib/priceList'
import { agentCatalogue, instructions, proposalFrom, type Product } from '@/lib/quoteBuilder'
import { readCatalogue } from '@/lib/quoteCatalogue'
import { comparePrices } from '@/lib/quoteSuppliers'

function error(message: string, status = 400) {
  return Response.json({ error: message }, { status })
}

async function suggest(brief: string, products: Product[]) {
  const catalogue = agentCatalogue(products)
  if (!catalogue.length) throw Error()
  const signal = AbortSignal.timeout(30000)
  const endpoint = process.env.QUOTE_AGENT_URL
  if (endpoint) {
    if (new URL(endpoint).protocol !== 'https:' || !process.env.QUOTE_AGENT_TOKEN) throw Error()
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.QUOTE_AGENT_TOKEN },
      body: JSON.stringify({ instructions, brief, catalogue }),
    })
    if (!response.ok) throw Error()
    return response.json()
  }
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw Error()
  const model = encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite')
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify({ brief, catalogue }) }] }],
      generationConfig: {
        responseMimeType: 'application/json', temperature: 0.1,
        responseJsonSchema: {
          type: 'object', required: ['items', 'unmatched'], properties: {
            items: { type: 'array', items: { type: 'object', required: ['productId', 'quantity'],
              properties: { productId: { type: 'string' }, quantity: { type: 'integer' } } } },
            unmatched: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    }),
  })
  if (!response.ok) throw Error()
  const result = await response.json()
  return JSON.parse(result.candidates[0].content.parts[0].text)
}

// The Compass proxy enforces the workspace login and SSO policy. Neither action
// accepts an endpoint, credentials, a company record or instructions to issue.
export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return error('Expected JSON.', 415)
  if (Number(request.headers.get('content-length')) > 20000) return error('Request too large.', 413)
  const account = await quoteAccount()
  if (!account) return error('Please sign in again.', 401)
  if (!account.canBuild) return error('Access denied.', 403)
  const body = await request.json().catch(() => null)
  if (body?.action === 'compare' && account.role === 'none') return error('Supplier pricing access required.', 403)
  const catalogue = await readCatalogue()
  if (body?.action === 'compare') {
    const { productId, quantity, term, sku } = body
    if (typeof sku !== 'string' || sku.length > 100 || !Number.isInteger(quantity) ||
      quantity < 1 || quantity > 100000 || ![1, 12, 24, 36].includes(term)) return error('Check SKU, quantity and billing.')
    const id = catalogue?.products.find(p => p.id === productId)?.paxId ?? null
    const results = await comparePrices({ sku: sku.trim(), quantity, term }, id)
    if (!results.length) return error('No configured supplier matches this line. Check the SKU and server configuration.')
    return Response.json({ results, checked: new Date().toISOString() })
  }
  if (body?.action !== 'suggest' || typeof body.brief !== 'string' || !body.brief.trim() || body.brief.length > 3000) {
    return error('Enter requirements in up to 3,000 characters.')
  }
  if (!catalogue) return error('Import the price model first.', 503)
  try {
    const products = sellingCatalogue(catalogue).products
    const result = await suggest(body.brief.trim(), products)
    return Response.json(proposalFrom(result, products))
  } catch {
    return error('No usable suggestion. Check the agent configuration or paste a structured response.', 502)
  }
}
