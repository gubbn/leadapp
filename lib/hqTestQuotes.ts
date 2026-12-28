import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto'
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTVerifyGetKey } from 'jose'

// This endpoint has no database client, staff session, pricing or mail access.
// The trusted HQ host selects both new app IDs locally. It must prove that
// selection for this exact token. Only public verification material is deployed.
// A local signature alone never grants access. Microsoft must also authorise the reader.
const pilot = {
  tenantHash: '03f2d1f1cdea183b8abfad9f968b934d72c36ffb38043ca00b2b860927410f78',
  publicKey: createPublicKey({
    format: 'der', type: 'spki', key: Buffer.from('MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAyJIERZ0sQ5CAOxsmyPqKgN8wMAX9AIr9udX6D8DHQnats2wzAc4JMwdZ70sRbaMT6oIoW5B7OdZtJb8bvqW8snvyhZ4yGAjutYuterLvfxFUev7Z+NJq/PZhVzG+ZazPDOD+ifGvQOzGF2052ZKvE+uru3pqAx9hgApJM7MwwfgH2kWTBolgZtot7G1TgdxS4QLVapvnxHvdHE2VwOwYDOxhyXnPrtkp5C3YBXDwBR1SFi3tv6WNuGtGanNzfHxAlPs8RG+B/cPshWoqeC/plQmfdsv/NXzu/qYm75KXtF+yu9VFcgsHsuiFX3fP7dy6/y5v1eMsJ2vvfEjcbTAVnezGWKqt8m7myvt04ZM1pxecG77f1vfz3lRwz4PGGcr+A+hi4Y1wD5eSlIEk+MbOC3Bwz5i66JGpR1MSSTIEdlh5gDCRfqaEP9DbFpqOiJf5bE1cXWY1Wbzyee1L6C315a5tGvBTqImZzhaPwbENd6NRPLrXHgeR5EJo4kYAQSHFAgMBAAE=', 'base64'),
  }),
}
type Trust = { tenantHash: string; publicKey: KeyObject }
const expiry = Date.parse('2027-01-27T21:16:47Z')
const guid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/
const keys = new Map<string, JWTVerifyGetKey>()
function signingKeys(tenant: string, v2: boolean) {
  const path = tenant + (v2 ? '/discovery/v2.0/keys' : '/discovery/keys')
  let set = keys.get(path)
  if (!set) {
    set = createRemoteJWKSet(new URL('https://login.microsoftonline.com/' + path), { timeoutDuration: 5000 })
    keys.set(path, set)
  }
  return set
}

async function authorised(token: string, signature: string, trust: Trust, resolve?: JWTVerifyGetKey) {
  // Check the HQ registration and tenant before any key discovery.
  const hint = decodeJwt(token)
  if (hint.ver !== '1.0' && hint.ver !== '2.0') return false
  const v2 = hint.ver === '2.0'
  const tenant = hint.tid
  const client = v2 ? hint.azp : hint.appid
  const api = typeof hint.aud === 'string' ? hint.aud.replace(/^api:\/\//, '') : ''
  if (typeof tenant !== 'string' || typeof client !== 'string' ||
      ![tenant, api, client].every(id => guid.test(id)) || new Set([tenant, api, client]).size !== 3 ||
      createHash('sha256').update(tenant).digest('hex') !== trust.tenantHash) return false
  const hash = createHash('sha256').update(token).digest('base64url')
  const registration = ['hq-compass-test-v1', tenant, api, client, hash].join(':')
  if (!verify('sha256', Buffer.from(registration), trust.publicKey, Buffer.from(signature, 'base64url'))) return false
  const issuer = v2 ? 'https://login.microsoftonline.com/' + tenant + '/v2.0' : 'https://sts.windows.net/' + tenant + '/'
  const {payload: p} = await jwtVerify(token, resolve ?? signingKeys(tenant, v2), {
    algorithms: ['RS256'], issuer, audience: v2 ? api : [api, 'api://' + api],
    requiredClaims: ['iat', 'nbf', 'exp', 'tid', 'oid', 'sub', 'ver', 'roles'],
  })
  return p.tid === tenant && typeof p.oid === 'string' && guid.test(p.oid) &&
    p.oid === p.sub && !('scp' in p) && (p.idtyp === undefined || p.idtyp === 'app') &&
    (v2 ? p.azp : p.appid) === client && (v2 ? p.azpacr : p.appidacr) === '2' &&
    Array.isArray(p.roles) && p.roles.length === 1 && p.roles[0] === 'HQ.Quotes.Read'
}

const selectedQuote = {
  id: 'test-q01', customerId: 'test-company01', contactId: 'test-contact01', version: 2,
  pdfId: 'test-pdf01-v2', sentAt: '2026-12-07T10:00:00Z', dispatchEvidenceId: 'test-dispatch01',
  changedAt: '2026-12-07T10:01:00Z', status: 'issued', stage: 'receipt_check', dueOn: '2026-12-10',
  lastManualContactAt: null, followUpSentOn: null, lastChasedOn: null, reply: 'none',
  contactHold: false, deferredUntil: null, contactActive: true, contactMatchesCompany: true,
  sendingOwner: 'hq-review', nurtureEnabled: false, attempt: 'none',
}

export async function testQuotes(request: Request, trust: Trust = pilot, resolve?: JWTVerifyGetKey, at = Date.now()) {
  const headers = { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization' }
  const deny = (status: number) => new Response(null, { status, headers })
  if (request.method !== 'GET') return deny(405)
  if (process.env.COMPASS_HQ_TEST_DISABLED === '1' || at >= expiry) return deny(503)
  const url = new URL(request.url)
  if (url.search || request.headers.has('range') || request.body) return deny(400)
  const value = request.headers.get('authorization') ?? ''
  if (value.length > 16384 || !/^Bearer [a-zA-Z0-9._-]+$/.test(value)) return deny(401)
  const registration = request.headers.get('x-hq-registration') || ''
  if (!/^[a-zA-Z0-9_-]{256,1024}$/.test(registration)) return deny(401)
  try {
    if (!await authorised(value.slice(7), registration, trust, resolve)) return deny(403)
  } catch {
    return deny(401)
  }
  return Response.json({
    environment: 'fictional', asOf: new Date().toISOString(), complete: true,
    nextCursor: null, quotes: [selectedQuote],
  }, { headers })
}
