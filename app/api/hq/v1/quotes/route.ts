import { testQuotes } from '@/lib/hqTestQuotes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Never turn HEAD into an implicit GET or accept mutations on this route.
export function GET(request: Request) { return testQuotes(request) }
export function HEAD() { return new Response(null, {status: 405, headers: { Allow: 'GET' }}) }
