import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import * as jose from 'jose'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const require = createRequire(import.meta.url)
const { NextRequest } = require('next/server')
const origin = 'https://compass.example'
const makeId = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
const [master, staff, tenant, clientId, oid, users, administrators] = [1,2,3,4,5,6,7].map(makeId)
const issuer = 'https://login.microsoftonline.com/' + tenant + '/v2.0'
const signing = await jose.generateKeyPair('RS256')
const db = await jose.generateKeyPair('ES256', { extractable: true })
const keyset = jose.createLocalJWKSet({ keys: [{ ...await jose.exportJWK(signing.publicKey), kid: 'fixture' }] })
const fixtures = {
  'server-only': {},
  jose: { ...jose, createRemoteJWKSet: () => keyset },
  './supabaseAdmin': { createSupabaseAdminClient: () => null },
}

function load(path, overrides = {}) {
  const filename = fileURLToPath(new URL('../' + (path.endsWith('.tsx') ? path : path + '.ts'), import.meta.url))
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const exports = {}
  const imports = { ...fixtures, ...overrides }
  new Function('exports', 'require', outputText)(exports, id => imports[id] ?? require(id))
  return exports
}

for (const name of ['authPolicy', 'compassDatabase', 'authConfig', 'previewDatabase', 'entra']) {
  const mod = load('lib/' + name)
  fixtures['./' + name] = fixtures['@/lib/' + name] = mod
}
const config = fixtures['./authConfig']
const entra = fixtures['./entra']
const database = fixtures['./compassDatabase']
const start = load('app/auth/microsoft/route').GET
const sqlKey = JSON.stringify({ ...await jose.exportJWK(db.privateKey), kid: 'db-test', alg: 'ES256', key_ops: ['sign', 'verify'] })
function setup({ id = master, sub = id, method = 'password', dbError = null } = {}) {
  Object.assign(process.env, {
    NODE_ENV: 'production', AUTH_MODE: 'm365', AUTH_MASTER_USER_ID: master, AUTH_APP_URL: origin,
    M365_SSO_CLIENT_ID: clientId, M365_SSO_TENANT_ID: tenant, M365_SSO_CLIENT_SECRET: 'fixture',
    M365_SSO_USE_SHARED_CREDENTIAL: 'false', COMPASS_SESSION_SECRET: randomBytes(32).toString('base64url'),
    COMPASS_PREVIEW_USER_ID: '', COMPASS_PREVIEW_LOGIN: '',
    ENTRA_GROUP_USERS: users, ENTRA_GROUP_ADMINISTRATORS: administrators,
    ENTRA_ACCOUNT_MAP: JSON.stringify({ [oid]: staff }),
    COMPASS_DATABASE_SIGNING_JWK: sqlKey,
  })
  const auth = {
    attempts: 0,
    async signInWithPassword() { auth.attempts++; return { data: { user: { id } } } },
    async getClaims() { return { data: { claims: { sub, amr: [{ method }] } } } },
    async signOut({ scope }) { auth.signedOut = scope },
  }
  const session = { dbToken: '', lookups: 0 }
  const route = name => load('app/auth/' + name + '/route', {
    '@/lib/supabaseServer': { createSupabaseServerClient: async () => ({ auth }) },
    '@/lib/compassDatabase': {
      ...database,
      mappedUser: async id => {
        session.lookups++
        return id === staff ? { id } : null
      },
      createDatabaseClient: token => {
        session.dbToken = token
        return { from: () => ({ select: () => ({ limit: async () => ({ error: dbError }) }) }) }
      },
    },
  })
  const finish = route('callback').GET
  const password = (from = origin, fallback = '') => route('password').POST(new NextRequest(origin + '/auth/password', {
    method: 'POST', headers: { origin: from, host: new URL(origin).host, cookie: entra.fallbackCookie + '=' + fallback },
    body: JSON.stringify({ email: 'fixture@example.invalid', password: 'test' }),
  }))
  const logout = () => route('logout').POST(new Request(origin + '/auth/logout', { method: 'POST', headers: { origin } }))
  return { auth, finish, password, session, logout }
}
async function flow(base = origin, check = false) {
  const page = '/quotes/prices?q=private'
  const host = new URL(base).host
  const res = await start(new NextRequest(base + '/auth/microsoft?next=' + encodeURIComponent(page) + (check ? '&check=1' : ''), {
    headers: { host },
  }))
  const location = new URL(res.headers.get('location'))
  const query = location.searchParams
  const cookie = res.headers.get('set-cookie') ?? ''
  const state = res.cookies.get(entra.stateCookie)?.value
  const request = (args = { code: 'fixture' }, cookieHeader = 'compass-signin=' + state) =>
    new NextRequest(base + '/auth/callback?' + new URLSearchParams({ state: query.get('state'), ...args }), {
      headers: { host, cookie: cookieHeader },
    })
  return { page, location, query, request, cookie, fallback: res.cookies.get(entra.fallbackCookie)?.value }
}
async function identity(nonce, extra = {}, key = signing.privateKey) {
  const now = Math.floor(Date.now() / 1000)
  return new jose.SignJWT({ oid, tid: tenant, sub: 'opaque', ver: '2.0', nonce, groups: [administrators],
    iss: issuer, aud: clientId, iat: now, nbf: now, exp: now + 3500, ...extra })
    .setProtectedHeader({ alg: 'RS256', kid: 'fixture' }).sign(key)
}

test('direct Microsoft redirect has a fixed callback, fresh state, nonce and PKCE with no private destination', async () => {
  setup()
  const { location, query, cookie } = await flow()
  assert.equal(location.origin + location.pathname, issuer.replace('/v2.0', '/oauth2/v2.0/authorize'))
  assert.equal(query.get('client_id'), clientId)
  assert.equal(query.get('redirect_uri'), origin + '/auth/callback')
  assert.equal(query.get('code_challenge_method'), 'S256')
  assert.equal(location.href.includes('private'), false)
  assert.equal(location.href.includes('fixture'), false)
  assert.ok(query.get('state') && query.get('nonce'))
  assert.notEqual((await flow()).query.get('state'), query.get('state'))
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=lax', 'Max-Age=600']) assert.ok(cookie.includes(flag))
})

test('checks Microsoft signatures, tenant, audience, nonce, expiration and overage', async () => {
  setup()
  const verify = async (extra, key) => entra.verifyMicrosoft(config.getAuthConfig(), await identity('n', extra, key), 'n')
  const other = await jose.generateKeyPair('RS256')
  await assert.rejects(verify({}, other.privateKey))
  for (const changes of [{ iss: 'other' }, { aud: 'other' }, { exp: 1 }, { nbf: 4102444800 }]) {
    await assert.rejects(verify(changes))
  }
  for (const changes of [{ nonce: 'other' }, { tid: master }, { oid: 'invalid' }]) {
    assert.deepEqual(await verify(changes), { error: 'sso_failed' })
  }
  for (const changes of [{ hasgroups: true }, { _claim_names: { groups: 'src1' } }]) {
    assert.deepEqual(await verify(changes), { error: 'group_claim_overage' })
  }
  assert.deepEqual(await verify({ groups: undefined, roles: [administrators] }), { error: 'group_claim_missing' })
  assert.deepEqual(await verify({ groups: ['Compass-Administrators'] }), { error: 'group_claim_format' })
  assert.deepEqual(await verify({ groups: [makeId(8)], email: 'master@example.com' }), { error: 'group_check_failed' })
})

test('optional production sign-in needs a published database key and preserves staff passwords', async t => {
  const { password, finish, session } = setup({ id: staff })
  Object.assign(process.env, {
    AUTH_MODE: 'm365-optional', AUTH_MASTER_USER_ID: '', NEXT_PUBLIC_SUPABASE_URL: 'https://project.example',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-fixture', SUPABASE_SERVICE_ROLE_KEY: 'admin-fixture',
  })
  const host = new URL(origin).host
  const options = () => config.getLoginOptions(config.getAuthConfig(), host)
  const pub = { ...await jose.exportJWK(db.publicKey), kid: 'db-test', alg: 'ES256' }
  let keys = []
  let idToken = ''
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).endsWith('/token')) return Response.json({ id_token: idToken })
    assert.equal(String(url), 'https://project.example/auth/v1/.well-known/jwks.json')
    assert.equal(init.headers, undefined)
    assert.equal(init.body, undefined)
    return Response.json({ keys })
  })
  assert.equal((await password()).status, 403)
  const unavailable = await flow()
  assert.equal(unavailable.query.get('error'), 'sso_unavailable')
  assert.equal((await password(origin, unavailable.fallback)).status, 200)
  keys = [{ ...pub, x: 'different' }]
  assert.equal((await options()).microsoft, false)
  keys = [pub]
  assert.deepEqual(await options(), { microsoft: true, ssoEnabled: false, preview: false })
  assert.equal((await config.getLoginOptions(config.getAuthConfig(), 'wrong.example')).microsoft, false)
  assert.equal((await flow(origin, true)).query.get('error'), 'sso_unavailable')
  for (const [name, value] of [['ENTRA_ACCOUNT_MAP', '{}'], ['AUTH_MASTER_USER_ID', staff],
    ['AUTH_MASTER_USER_ID', 'invalid'], ['COMPASS_DATABASE_SIGNING_JWK', '{}'], ['SUPABASE_SERVICE_ROLE_KEY', '']]) {
    const previous = process.env[name]
    process.env[name] = value
    assert.equal((await options()).microsoft, false)
    assert.equal((await password(origin, (await flow()).fallback)).status, 200)
    process.env[name] = previous
  }
  const { query, request, page } = await flow()
  idToken = await identity(query.get('nonce'))
  const completed = await finish(request())
  assert.equal(completed.headers.get('location'), origin + page)
  const cookie = completed.cookies.get(entra.sessionCookie).value
  const account = await entra.readWorkspaceSession(config.getAuthConfig(), cookie)
  assert.equal(account.id, staff)
  assert.equal(account.role, 'editor')
  assert.equal(account.local, null)
  assert.equal(session.lookups, 1)
  assert.equal((await jose.jwtVerify(session.dbToken, db.publicKey)).payload.sub, staff)
  assert.equal((await password()).status, 403)
  const failed = await finish((await flow()).request({ error: 'temporarily_unavailable' }))
  assert.equal((await password(origin, failed.cookies.get(entra.fallbackCookie).value)).status, 200)
  process.env.ENTRA_ACCOUNT_MAP = JSON.stringify({ [makeId(8)]: staff })
  assert.equal(await entra.readWorkspaceSession(config.getAuthConfig(), cookie), null)
  const unmapped = await flow()
  idToken = await identity(unmapped.query.get('nonce'))
  assert.equal(new URL((await finish(unmapped.request())).headers.get('location')).searchParams.get('error'), 'access_denied')
  process.env.AUTH_MODE = 'password'
  assert.equal((await options()).microsoft, false)
  assert.equal((await password()).status, 200)
})

test('workspace login denies a verified but unmapped Microsoft user before a database lookup', async t => {
  const { finish, session } = setup()
  const { query, request } = await flow()
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: await identity(query.get('nonce'), { oid: master }) }))
  const res = await finish(request({ code: 'fixture', check: '1' }))
  assert.equal(new URL(res.headers.get('location')).searchParams.get('error'), 'access_denied')
  assert.equal(session.lookups, 0)
  assert.equal(res.cookies.has(entra.sessionCookie), false)
  assert.equal(res.cookies.get(entra.fallbackCookie).value, '')
  assert.equal(res.cookies.has(entra.checkCookie), false)
})

test('only localhost in development preview offers the group check, with no account or database setup', async t => {
  const { finish, session } = setup()
  const local = 'http://localhost:3000'
  assert.equal((await flow(local, true)).query.get('error'), 'sso_unavailable')
  process.env.NODE_ENV = 'development'
  process.env.AUTH_MODE = 'm365-preview'
  assert.equal((await flow(origin, true)).query.get('error'), 'sso_unavailable')
  delete process.env.AUTH_MASTER_USER_ID
  delete process.env.ENTRA_ACCOUNT_MAP
  delete process.env.COMPASS_DATABASE_SIGNING_JWK
  assert.equal((await flow(local)).query.get('error'), 'sso_unavailable')
  let idToken
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: idToken }))
  let lastResult
  for (const groups of [[users], [administrators], [administrators, users], [], [makeId(9)]]) {
    const { query, request } = await flow(local, true)
    assert.equal(query.get('redirect_uri'), local + '/auth/callback')
    assert.equal(query.get('prompt'), 'select_account')
    idToken = await identity(query.get('nonce'), { groups })
    const res = await finish(request({ code: 'fixture', check: '0' }))
    const location = new URL(res.headers.get('location'))
    assert.equal(location.pathname, '/login')
    assert.equal(location.href.includes(oid), false)
    assert.equal(res.cookies.has(entra.sessionCookie), false)
    assert.equal(session.lookups, 0)
    assert.equal(session.dbToken, '')
    if (!groups.includes(users) && !groups.includes(administrators)) {
      assert.equal(location.searchParams.get('error'), groups.length ? 'group_check_failed' : 'group_claim_missing')
      assert.equal(res.cookies.has(entra.checkCookie), false)
      continue
    }
    assert.equal(location.searchParams.get('checked'), '1')
    const cookie = res.cookies.get(entra.checkCookie)
    assert.equal(cookie.path, '/login')
    assert.equal(cookie.httpOnly, true)
    assert.equal(cookie.maxAge, 120)
    assert.equal(cookie.value.includes(oid), false)
    assert.deepEqual(await entra.readGroupCheck(config.getAuthConfig(), cookie.value), {
      oid, administrator: groups.includes(administrators),
    })
    lastResult = cookie.value
  }
  Object.assign(process.env, { AUTH_MASTER_USER_ID: master, ENTRA_ACCOUNT_MAP: JSON.stringify({ [oid]: staff }),
    COMPASS_DATABASE_SIGNING_JWK: sqlKey })
  assert.equal(config.microsoftAvailable(config.getAuthConfig()), true)
  assert.equal(await entra.readWorkspaceSession(config.getAuthConfig(), lastResult), null)
  const pending = await flow(local, true)
  const diagnostic = await finish(pending.request({ error: 'server_error' }))
  assert.equal(diagnostic.cookies.get(entra.fallbackCookie).value, '')
  process.env.AUTH_MODE = 'm365'
  const stopped = await finish(pending.request())
  assert.equal(new URL(stopped.headers.get('location')).searchParams.get('error'), 'sso_unavailable')
  assert.equal(stopped.cookies.has(entra.sessionCookie), false)
})

test('no code exchange for invalid state, tampering, provider errors or cancellation', async t => {
  const { finish } = setup()
  const { request } = await flow()
  let contacted = false
  t.mock.method(globalThis, 'fetch', async () => { contacted = true })
  for (const req of [request({ state: 'wrong', code: 'fixture' }), request(undefined, ''), request(undefined, 'compass-signin=fake'),
    request({ error: 'access_denied', error_description: 'private-detail' }), request({}),
    request({ error: 'server_error', state: 'wrong' }), request({ error: 'server_error' }, '')]) {
    const res = await finish(req)
    assert.equal(new URL(res.headers.get('location')).pathname, '/login')
    assert.equal(res.headers.get('location').includes('private-detail'), false)
    assert.equal(res.cookies.has('compass-entra'), false)
    assert.equal(res.cookies.get('compass-signin').value, '')
    assert.equal(res.cookies.get(entra.fallbackCookie).value, '')
  }
  assert.equal(contacted, false)
})

test('the login page renders password controls only for a matching fallback or password-only mode', async () => {
  const { finish } = setup()
  const LoginForm = load('app/login/LoginForm.tsx', {
    'next/image': { default: () => null },
    './PasswordForm': load('app/login/PasswordForm.tsx'),
  })
  const jar = new Map()
  const page = load('app/login/page.tsx', {
    './LoginForm': LoginForm,
    'next/headers': { cookies: async () => jar, headers: async () => new Headers({ host: new URL(origin).host }) },
  }).default
  const html = async error => renderToStaticMarkup(await page({ searchParams: Promise.resolve({ error, next: '/onboarding' }) }))
  const login = await html()
  assert.match(login, /Sign in to Compass/)
  assert.match(login, /Sign in with Microsoft 365/)
  assert.doesNotMatch(login, /authori[sz]ed work account|authori[sz]ed Fixing IT team members only/i)
  for (const error of [undefined, 'sso_failed', 'sso_provider', 'sso_account', 'sso_unavailable', 'access_denied']) {
    assert.doesNotMatch(await html(error), /password|master account/i)
  }
  const failure = await finish((await flow()).request({ error: 'server_error' }))
  const marker = failure.cookies.get(entra.fallbackCookie)
  jar.set(entra.fallbackCookie, marker)
  assert.match(await html('sso_provider'), /Use Compass password/)
  assert.match(await html('sso_provider'), /next=%2Fonboarding/)
  assert.doesNotMatch(await html('sso_account'), /password/i)
  assert.doesNotMatch(await html(), /password/i)
  jar.set(entra.fallbackCookie, { value: marker.value + 'broken' })
  assert.doesNotMatch(await html('sso_provider'), /password/i)
  process.env.AUTH_MODE = 'password'
  assert.match(await html(), /type="password"/)
})

test('a short-lived Microsoft failure marker allows a retry without granting a session', async t => {
  const { auth, finish, password, logout } = setup()
  const { request, fallback } = await flow()
  assert.equal(fallback, '')
  const failed = await finish(request({ error: 'server_error' }))
  const marker = failed.cookies.get(entra.fallbackCookie)
  assert.equal(marker.maxAge, 300)
  assert.ok(marker.httpOnly && marker.secure)
  assert.equal(marker.sameSite, 'lax')
  const settings = config.getAuthConfig()
  assert.equal(await entra.readPasswordFallback(settings, marker.value), 'sso_provider')
  assert.equal(await entra.readWorkspaceSession(settings, marker.value), null)
  for (const invalid of ['', 'sso_provider', marker.value + 'modified', (await entra.beginSignIn(settings, origin, '/')).cookie]) {
    assert.equal((await password(origin, invalid)).status, 403)
  }
  assert.equal(auth.attempts, 0)
  const accepted = await password(origin, marker.value)
  assert.equal(accepted.status, 200)
  assert.equal(accepted.cookies.get(entra.fallbackCookie).value, '')
  assert.equal((await logout()).cookies.get(entra.fallbackCookie).value, '')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 301000 })
  assert.equal((await password(origin, marker.value)).status, 403)
  assert.equal(auth.attempts, 1)
})

test('only service failures during exchange allow password fallback', async t => {
  const { finish } = setup()
  const { request } = await flow()
  let error = 'invalid_grant'
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error }, { status: 400 }))
  const rejected = await finish(request())
  assert.equal(rejected.cookies.get(entra.fallbackCookie).value, '')
  error = 'temporarily_unavailable'
  const failed = await finish(request())
  assert.ok(failed.cookies.get(entra.fallbackCookie).value)
})

test('callback establishes an encrypted session and an RLS credential for the mapped UUID', async t => {
  const { finish, session } = setup()
  const { page, query, request } = await flow()
  const idToken = await identity(query.get('nonce'))
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, issuer.replace('/v2.0', '/oauth2/v2.0/token'))
    assert.equal(options.body.get('redirect_uri'), origin + '/auth/callback')
    assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'), query.get('code_challenge'))
    return Response.json({ id_token: idToken })
  })
  const res = await finish(request())
  assert.equal(res.headers.get('location'), origin + page)
  const cookie = res.cookies.get('compass-entra').value
  assert.equal(res.cookies.get(entra.fallbackCookie).value, '')
  const principal = await entra.readWorkspaceSession(config.getAuthConfig(), cookie)
  assert.equal(principal.id, staff)
  assert.equal(principal.role, 'editor')
  assert.equal(await entra.readWorkspaceSession(config.getAuthConfig(), cookie + 'broken'), null)
  const { payload } = await jose.jwtVerify(session.dbToken, db.publicKey)
  assert.equal(payload.sub, staff)
  assert.equal(payload.role, 'authenticated')
  assert.equal(payload.compass_admin, true)
  assert.ok(payload.exp - payload.iat <= 300)
  assert.equal(payload.groups, undefined)
  assert.equal(res.headers.get('set-cookie').includes(idToken), false)
  process.env.ENTRA_GROUP_ADMINISTRATORS = makeId(9)
  assert.equal(await entra.readWorkspaceSession(config.getAuthConfig(), cookie), null)
})

test('ordinary staff database tokens cannot claim administrator access', async () => {
  setup()
  const { token } = await database.databaseToken(staff, Math.floor(Date.now() / 1000) + 120, false)
  const { payload } = await jose.jwtVerify(token, db.publicKey)
  assert.equal(payload.compass_admin, false)
  assert.equal(payload.role, 'authenticated')
})
test('no session if the database rejects the signed identity', async t => {
  const { finish } = setup({ dbError: { code: 'failed' } })
  const { query, request } = await flow()
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: await identity(query.get('nonce')) }))
  const res = await finish(request())
  assert.equal(new URL(res.headers.get('location')).searchParams.get('error'), 'sso_database')
  assert.equal(await entra.readPasswordFallback(config.getAuthConfig(), res.cookies.get(entra.fallbackCookie).value), 'sso_database')
  assert.equal(res.cookies.has('compass-entra'), false)
})
test('emergency password login is same-origin, independent of Microsoft and restricted to one UUID', async () => {
  const valid = setup()
  delete process.env.COMPASS_DATABASE_SIGNING_JWK
  delete process.env.M365_SSO_CLIENT_SECRET
  assert.equal((await valid.password()).status, 403)
  assert.equal((await valid.password(origin, (await flow()).fallback)).status, 200)
  delete process.env.COMPASS_SESSION_SECRET
  assert.equal((await valid.password()).status, 200)
  assert.equal((await valid.password('https://other.example')).status, 403)
  for (const opts of [{ id: staff }, { sub: staff }, { method: 'oauth' }]) {
    const { auth, password, finish } = setup(opts)
    const failed = await finish((await flow()).request({ error: 'server_error' }))
    assert.equal((await password(origin, failed.cookies.get(entra.fallbackCookie).value)).status, 403)
    assert.equal(auth.signedOut, 'local')
  }
})
test('production disallows preview and missing group configuration fails closed', async () => {
  setup()
  process.env.AUTH_MODE = 'm365-preview'
  assert.throws(config.getAuthConfig, /Invalid AUTH_MODE/)
  process.env.NODE_ENV = 'development'
  process.env.ENTRA_GROUP_USERS = ''
  process.env.ENTRA_GROUP_ADMINISTRATORS = ''
  assert.equal((await config.getLoginOptions()).microsoft, false)
})

test('Microsoft pricing access follows the administrator group even when the password allowlist differs', async () => {
  setup()
  process.env.QUOTE_PRICE_ACCESS = JSON.stringify({ editors: [staff], restrictBuilder: true })
  const { entraPermissions } = fixtures['./authPolicy']
  const groups = config.getAuthConfig().groups
  const account = { user: { id: staff }, direct: entraPermissions([users], groups) }
  const { quoteAccount } = load('lib/priceAccess', {
    './userSettingsServer': { getSettingsAccount: async () => account },
    './priceList': { priceRole: () => 'editor' },
  })
  assert.deepEqual(await quoteAccount(), { userId: staff, role: 'none', canBuild: false, canDelete: false, canManageTerms: false, canManageProfit: false })
  account.direct = entraPermissions([administrators], groups)
  assert.deepEqual(await quoteAccount(), { userId: staff, role: 'editor', canBuild: true, canDelete: true, canManageTerms: true, canManageProfit: true })
  account.direct = null
  assert.deepEqual(await quoteAccount(), { userId: staff, role: 'editor', canBuild: true, canDelete: false, canManageTerms: false, canManageProfit: false })
})

test('the customer approval badge only appears on won quotes', () => {
  const Badge = load('app/components/ApprovedQuoteBadge.tsx').default
  assert.match(renderToStaticMarkup(Badge({ status: 'won' })), /Approved/)
  for (const status of ['issued', 'chased', 'lost', 'withdrawn', 'abandoned']) {
    assert.equal(renderToStaticMarkup(Badge({ status })), '')
  }
})

test('quote margins follow the saved or overridden forecast and stay out of customer and standard staff views', () => {
  const actions = load('lib/quoteActions')
  const builder = load('lib/quoteBuilder')
  const editor = load('app/quotes/ProfitEditor.tsx', {
    '@/lib/quoteActions': actions, '@/lib/crm': load('lib/crm'), './quoteRegister': {},
  })
  const quote = { id: makeId(20), quote_number: 'Q1', one_off_value: 100, subscription_value: 50 }
  const renderProfit = amount => renderToStaticMarkup(createElement(editor.default, { quote, amount }))
  assert.match(renderProfit(30), /20\.0%/)
  assert.match(renderProfit(-15), /-10\.0%/)
  assert.doesNotMatch(renderProfit(null), /\d%/)

  const { Summary, Preview, trackerNotes } = load('app/quotes/builder/Summary.tsx', {
    '@/lib/quoteActions': actions, '@/lib/quoteBuilder': builder, '../ProfitEditor': editor,
    './Assist': {}, 'next/image': { default: () => null },
  })
  const draft = { reference: 'Q1', date: '2026-12-01', message: '', vat: 20,
    lines: [{ ...builder.newLine(), name: 'Install', pricing: 'fixed', cost: 60, sell: 100 }] }
  const totals = builder.calculate(draft)
  const internal = renderToStaticMarkup(createElement(Summary, {
    totals, internal: true, forecast: { value: '25', manual: true, change() {} },
  }))
  assert.match(internal, /25\.0%/)
  assert.match(internal, /40\.0%/)
  const copy = builder.customerCopy(draft, totals)
  const standard = renderToStaticMarkup(createElement(Summary, { totals, internal: false }))
  const preview = renderToStaticMarkup(createElement(Preview, { copy, company: 'Example', contact: 'Sam' }))
  for (const text of [standard, preview, trackerNotes(copy)]) {
    assert.doesNotMatch(text, /margin|profit|25\.0%|40\.0%/i)
  }
})

test('only Microsoft admins can read and record quote profits, bounded by quote visibility', async () => {
  const id = makeId(20)
  let account = null
  let stored = null
  let calls = 0
  const visible = {
    from: () => ({
      select() { return this }, order() { return this }, limit() { return this },
      eq(key, value) { if (key === 'id') this.id = value; return this },
      maybeSingle() { return { data: this.id === id ? { id } : null } },
      data: [{ id }],
    }),
  }
  const admin = {
    from(table) {
      assert.equal(table, 'quote_profits')
      return {
        select() { return this },
        in(key, ids) {
          assert.equal(key, 'quote_id')
          assert.deepEqual(ids, [id])
          return { data: stored ? [stored] : [] }
        },
        upsert(row) { stored = row; return {} },
        delete() { return { eq() { stored = null; return {} } } },
      }
    },
    rpc(name, args) {
      assert.equal(name, 'record_quote_with_profit')
      assert.equal(args.p_actor, staff)
      assert.equal(args.p_amount, 3.99)
      assert.equal(args.p_quote.chase_due_date, '2026-12-23')
      return { data: id }
    },
  }
  const routes = load('app/api/quotes/profit/route', {
    '@/lib/quoteIssue': load('lib/quoteIssue'),
    '@/lib/quoteActions': load('lib/quoteActions'),
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
    '@/lib/supabaseAdmin': { createSupabaseAdminClient: () => { calls++; return admin } },
  })
  const send = (method, body, site = 'same-origin') => routes[method](new Request(origin + '/api/quotes/profit', {
    method, headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': site }, body: JSON.stringify(body),
  }))
  const edit = { id, profit: '-4.05', administrator: true, updated_by: master }
  assert.equal((await send('GET')).status, 401)
  for (const direct of [null, { administrator: false }]) {
    account = { user: { id: staff }, direct, supabase: visible }
    for (const method of ['GET', 'POST', 'PATCH']) {
      assert.equal((await send(method, method === 'GET' ? undefined : edit)).status, 403)
    }
  }
  assert.equal(calls, 0)
  account.direct = { administrator: true }
  assert.equal((await send('PATCH', edit, 'cross-site')).status, 400)
  assert.equal((await send('PATCH', { ...edit, profit: '1.234' })).status, 400)
  assert.equal((await send('PATCH', { ...edit, id: makeId(21) })).status, 404)
  assert.equal(stored, null)
  assert.equal((await send('PATCH', edit)).status, 200)
  assert.equal(stored.updated_by, staff)
  const result = await send('GET')
  assert.match(result.headers.get('Cache-Control'), /no-store/)
  assert.deepEqual(await result.json(), { amounts: { [id]: -4.05 } })
  assert.equal((await send('PATCH', { id, profit: '' })).status, 200)
  assert.equal(stored, null)
  const quote = { company_id: master, contact_id: id, quote_number: 'Cust001', issued_on: '2026-12-16',
    one_off_value: 20, subscription_value: 0, chase_due_date: '2027-12-23' }
  assert.equal((await send('POST', { quote, profit: '3.99', actor: master })).status, 201)
  assert.equal((await send('POST', { quote: { ...quote, contact_id: master }, profit: '3.99' })).status, 400)
})

test('quote users can select terms and only Microsoft administrators can manage the shared library', async () => {
  let account = null
  let variant
  const routes = load('app/api/quotes/terms/route', {
    '@/lib/priceAccess': { quoteAccount: async () => account },
    '@/lib/quoteBuilder': load('lib/quoteBuilder'),
    '@/lib/quoteTermsServer': {
      getTerms: async () => variant ? [variant] : [],
      saveTerms: async (fields, actor, previous) => {
        assert.equal(actor, staff)
        assert.deepEqual(Object.keys(fields).sort(), ['body', 'name'])
        if (previous && previous.revision !== variant.revision) return 'conflict'
        if (!previous && variant) return 'duplicate'
        variant = { ...fields, id: makeId(24), revision: (previous?.revision ?? 0) + 1 }
        return variant
      },
    },
  })
  const create = { name: '  Hardware  ', body: 'First line\r\nSecond line', updated_by: master, canManageTerms: true }
  const send = (method, data, site = 'same-origin') => routes[method](new Request(origin + '/api/quotes/terms', {
    method, headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': site }, body: JSON.stringify(data),
  }))
  assert.equal((await routes.GET()).status, 401)
  assert.equal((await send('POST', create)).status, 401)
  account = { userId: staff, canBuild: false, canManageTerms: false }
  assert.equal((await routes.GET()).status, 403)
  account.canBuild = true
  assert.deepEqual(await (await routes.GET()).json(), { canManage: false, variants: [] })
  assert.equal((await send('POST', create)).status, 403)
  assert.equal((await send('PATCH', create)).status, 403)
  account.canManageTerms = true
  assert.equal((await send('POST', create, 'cross-site')).status, 400)
  assert.equal((await send('POST', { ...create, body: ' ' })).status, 400)
  assert.equal((await send('POST', { ...create, body: 'a'.repeat(50001) })).status, 400)
  assert.equal((await send('PATCH', create)).status, 400)
  assert.equal((await send('POST', create)).status, 201)
  assert.deepEqual(variant, { name: 'Hardware', body: 'First line\nSecond line', id: makeId(24), revision: 1 })
  assert.equal((await send('POST', create)).status, 409)
  const edit = { ...variant, body: 'Updated' }
  assert.equal((await send('PATCH', edit)).status, 200)
  assert.equal((await send('PATCH', edit)).status, 409)
  assert.equal(variant.revision, 2)
  account.canManageTerms = false
  const response = await routes.GET()
  assert.match(response.headers.get('Cache-Control'), /no-store/)
  assert.deepEqual(await response.json(), { variants: [variant], canManage: false })
})

test('the quote builder only accepts authorised supplier comparisons', async () => {
  let role = 'editor'
  let reads = 0
  const comparisons = []
  const { POST } = load('app/api/quotes/builder/route', {
    '@/lib/priceList': load('lib/priceList'),
    '@/lib/priceAccess': { quoteAccount: async () => ({ canBuild: true, role }) },
    '@/lib/quoteCatalogue': { readCatalogue: async () => {
      reads++
      return { products: [{ id: 'test', paxId: 'supplier-id' }] }
    } },
    '@/lib/quoteSuppliers': { comparePrices: async (query, id) => {
      comparisons.push({ query, id })
      return [{ name: 'Supplier', rates: [] }]
    } },
  })
  const post = body => POST(new Request(origin + '/api/quotes/builder', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }))
  const query = { sku: 'A', quantity: 2, term: 12 }
  const compare = { action: 'compare', productId: 'test', ...query }
  assert.equal((await post({ action: 'suggest', brief: 'Test' })).status, 400)
  assert.equal((await post({ ...compare, previewPaxId: 'bad-id' })).status, 400)
  role = 'viewer'
  assert.equal((await post({ ...compare, previewPaxId: makeId(57) })).status, 403)
  role = 'none'
  assert.equal((await post(compare)).status, 403)
  assert.equal(reads, 0)
  assert.equal(comparisons.length, 0)
  role = 'editor'
  assert.equal((await post(compare)).status, 200)
  assert.deepEqual(comparisons, [{ query, id: 'supplier-id' }])
  assert.equal((await post({ ...compare, previewPaxId: makeId(57) })).status, 200)
  assert.equal(comparisons[1].id, makeId(57))
  assert.equal(reads, 1)
})

test('price creators can add shared or restricted products and preserve mappings on later edits', async () => {
  const list = load('lib/priceList')
  const prices = { sell: 22, cost: 11, multiplier: 2, offer: null, term: 12 }
  const base = { rates: { vat: 20 }, products: [{ ...list.blankProduct(), ...prices, id: 'abc', name: 'Existing', source: 2, agent: false }] }
  const current = new Map()
  const readCatalogue = async () => list.mergePrices(base, Array.from(current.values()))
  let role = null
  const routes = load('app/api/quotes/prices/route', {
    '@/lib/priceAccess': { quoteAccount: async () => role && { userId: staff, role } },
    '@/lib/priceList': list, '@/lib/quoteCatalogue': { readCatalogue },
    '@/lib/quoteActions': { quoteToday: () => '2026-12-17' },
    '@/lib/priceChanges': { appendPrice: async row => {
      if (current.get(row.product_id)?.revision >= row.revision) return false
      current.set(row.product_id, JSON.parse(JSON.stringify(row)))
      return true
    } },
  })
  const request = (body, method = 'POST', site = 'same-origin') => routes[method](new Request(origin + '/api/quotes/prices', {
    method, headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': site }, body: JSON.stringify(body),
  }))
  const create = { name: '  New   service  ', check: true, prices, paxId: makeId(50), id: 'abc', changed_by: master }
  assert.equal((await request(create)).status, 401)
  for (role of ['viewer', 'none']) assert.equal((await request(create)).status, 403)
  role = 'editor'
  assert.equal((await request(create, 'POST', 'cross-site')).status, 400)
  for (const bad of [{ name: ' ' }, { name: 'a'.repeat(201) }, { prices: { ...prices, sell: -5 } },
    { prices: { ...prices, term: 6 } }, { restricted: 'false' }, { paxId: '../products' }]) {
    assert.equal((await request({ ...create, ...bad })).status, 400)
  }
  assert.equal((await request({ ...create, name: ' EXISTING ' })).status, 409)
  assert.equal(current.size, 0)
  const attempts = await Promise.all([request(create), request({ ...create, name: 'New service' })])
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409])
  const { product } = await attempts.find(r => r.status === 201).json()
  assert.match(product.id, /^[0-9a-f]{12}$/)
  assert.equal(product.name, 'New service')
  assert.equal(product.revision, 1)
  assert.equal(product.checked, '2026-12-17')
  assert.equal(current.get(product.id).changed_by, staff)
  assert.equal((await request({ ...create, name: 'NEW SERVICE' })).status, 409)
  assert.equal((await request({ ...create, name: 'Private', restricted: true, check: false })).status, 201)
  const book = await readCatalogue()
  assert.deepEqual(book.products[1], product)
  const standard = list.sellingCatalogue(book)
  assert.deepEqual(standard.products.map(p => p.name), ['New service'])
  assert.equal(standard.products[0].cost, null)
  assert.equal(standard.products[0].paxId, null)
  const edit = { id: product.id, revision: 1, prices: { ...prices, sell: 33 }, restricted: true, check: false }
  assert.equal((await request(edit, 'PATCH')).status, 200)
  assert.equal((await request(edit, 'PATCH')).status, 409)
  const updated = await readCatalogue()
  assert.equal(updated.products[1].name, product.name)
  assert.equal(updated.products[1].sell, 33)
  assert.equal(updated.products[1].checked, null)
  assert.equal(updated.products[1].paxId, create.paxId)
  assert.equal(list.sellingCatalogue(updated).products.length, 0)
  assert.equal((await request({ ...edit, revision: 2, restricted: false, paxId: null }, 'PATCH')).status, 200)
  assert.equal((await readCatalogue()).products[1].paxId, null)
  const forged = { ...edit, id: 'abc', revision: 0, restricted: false,
    prices: { ...prices, custom: { name: 'Other', restricted: false }, agent: true } }
  assert.equal((await request(forged, 'PATCH')).status, 200)
  assert.equal((await readCatalogue()).products[0].agent, false)
  assert.equal((await readCatalogue()).products[0].name, 'Existing')
})

test('only administrators can delete or restore a product at its current price revision', async () => {
  const list = load('lib/priceList')
  const original = { ...list.blankProduct(), id: '111111111111', name: 'Setup', source: 85,
    sell: null, cost: 12, checked: '2026-11-03', paxId: makeId(64), agent: false }
  const base = { rates: { vat: 20 }, products: [original] }
  const revisions = []
  const readCatalogue = async ({ includeDeleted = false } = {}) => list.mergePrices(base, revisions, includeDeleted)
  let account = null
  const routes = load('app/api/quotes/prices/route', {
    '@/lib/priceAccess': { quoteAccount: async () => account },
    '@/lib/priceList': list, '@/lib/quoteCatalogue': { readCatalogue },
    '@/lib/priceChanges': { appendPrice: async row => {
      if (revisions.some(r => r.product_id === row.product_id && r.revision === row.revision)) return false
      revisions.push(row)
      return true
    } },
    '@/lib/quoteActions': { quoteToday: () => '2026-12-17' },
  })
  const send = (method, body, site = 'same-origin') => routes[method](new Request(origin + '/api/quotes/prices', {
    method, headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': site }, body: JSON.stringify(body),
  }))
  const remove = { id: original.id, revision: 0, canDelete: true, administrator: true, changed_by: master }
  const restore = { id: original.id, revision: 1, action: 'restore' }
  const prices = { cost: 5, sell: 10, multiplier: 2, term: 1, offer: null }
  assert.equal((await send('DELETE', remove)).status, 401)
  for (const role of ['none', 'viewer', 'editor']) {
    account = { role, userId: staff, canDelete: false }
    assert.equal((await send('DELETE', remove)).status, 403)
    assert.equal((await send('PATCH', restore)).status, 403)
  }
  account = { role: 'editor', userId: staff, canDelete: true }
  assert.equal((await send('DELETE', remove, 'cross-site')).status, 400)
  assert.equal((await send('DELETE', { id: original.id })).status, 400)
  assert.equal((await send('DELETE', { id: 'unknown', revision: 0 })).status, 404)
  assert.equal((await send('DELETE', { ...remove, revision: 99 })).status, 409)
  assert.equal(revisions.length, 0)
  const results = await Promise.all([send('DELETE', { ...remove, prices }), send('DELETE', remove)])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  assert.equal(revisions.length, 1)
  assert.equal(revisions[0].changed_by, staff)
  assert.equal(revisions[0].prices.sell, null)
  assert.equal((await readCatalogue()).products.length, 0)
  assert.equal((await readCatalogue({ includeDeleted: true })).products[0].deleted, true)
  assert.equal((await send('DELETE', { ...remove, revision: 1 })).status, 409)
  assert.equal((await send('PATCH', { ...remove, revision: 1, check: true, prices })).status, 409)
  const response = await send('PATCH', { ...restore, prices, restricted: false })
  assert.equal(response.status, 200)
  const { product } = await response.json()
  assert.equal(product.deleted, false)
  assert.equal(product.revision, 2)
  assert.equal(product.sell, null)
  assert.equal(product.paxId, original.paxId)
  assert.equal(product.checked, original.checked)
  assert.equal(product.agent, false)
  assert.equal((await send('PATCH', restore)).status, 409)
  assert.equal((await send('DELETE', remove)).status, 409)

  // A password editor cannot inject the deletion flag into a normal create or edit.
  account.canDelete = false
  const custom = { name: 'Custom', prices: { ...prices, deleted: true }, check: true, restricted: true, paxId: makeId(50) }
  const { product: created } = await (await send('POST', custom)).json()
  assert.equal(created.deleted, false)
  assert.equal((await send('PATCH', { id: created.id, revision: 1, ...custom })).status, 200)
  assert.equal((await readCatalogue()).products.length, 2)
  account.canDelete = true
  assert.equal((await send('DELETE', { id: created.id, revision: 2 })).status, 200)
  assert.equal((await readCatalogue()).products.length, 1)
  assert.equal((await send('POST', custom)).status, 409)
  const restored = await send('PATCH', { id: created.id, revision: 3, action: 'restore' })
  assert.equal(restored.status, 200)
  const item = (await restored.json()).product
  assert.equal(item.name, 'Custom')
  assert.equal(item.agent, false)
  assert.equal(item.sell, prices.sell)
  assert.equal(item.paxId, custom.paxId)
  assert.equal(list.sellingCatalogue(await readCatalogue()).products.length, 0)
})

test('only price editors can search Pax8 and invalid requests stay local', async () => {
  let role = 'viewer', configured = true
  const searches = []
  const { POST } = load('app/api/quotes/prices/pax8/route', {
    '@/lib/priceAccess': { quoteAccount: async () => ({ role }) },
    '@/lib/priceList': load('lib/priceList'),
    '@/lib/quoteSuppliers': {
      suppliers: () => ({ pax: configured }),
      searchPaxProducts: async query => {
        searches.push(query)
        return [{ id: 'invalid' }, { name: 'Product', id: makeId(77) }]
      },
    },
  })
  const search = text => POST(new Request(origin + '/api/quotes/prices/pax8', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ search: text }),
  }))
  assert.equal((await search('Office')).status, 403)
  role = 'editor'
  assert.equal((await search(' ')).status, 400)
  configured = false
  assert.equal((await search('Office')).status, 503)
  assert.deepEqual(searches, [])
  configured = true
  const result = await search(' Office ')
  assert.deepEqual(searches, ['Office'])
  assert.deepEqual((await result.json()).products, [{ name: 'Product', id: makeId(77) }])
})

test('the price API accepts an administrator alone and rejects ordinary staff writes', async () => {
  setup()
  const { entraPermissions } = fixtures['./authPolicy']
  const groups = config.getAuthConfig().groups
  const priceList = load('lib/priceList')
  const prices = { cost: 5, sell: 10, term: 12, multiplier: 2, offer: null }
  const item = { id: '000000000001', revision: 0, ...prices }
  const writes = []
  let membership = [users]
  const access = load('lib/priceAccess', {
    './userSettingsServer': { getSettingsAccount: async () => ({
      user: { id: staff }, direct: entraPermissions(membership, groups),
    }) },
    './priceList': priceList,
  })
  const { GET, PATCH } = load('app/api/quotes/prices/route', {
    '@/lib/priceAccess': access,
    '@/lib/priceList': priceList,
    '@/lib/quoteCatalogue': { readCatalogue: async () => ({ products: [item] }) },
    '@/lib/priceChanges': { appendPrice: async change => writes.push(change) },
    '@/lib/quoteActions': { quoteToday: () => '2026-12-17' },
  })
  const save = () => PATCH(new Request(origin + '/api/quotes/prices', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: item.id, revision: 0, check: true, prices: { ...prices, sell: 12 } }),
  }))
  assert.equal((await (await GET()).json()).role, 'none')
  assert.equal((await save()).status, 403)
  assert.equal(writes.length, 0)
  membership = [administrators]
  assert.equal((await (await GET()).json()).role, 'editor')
  assert.equal((await save()).status, 200)
  assert.equal(writes[0].prices.sell, 12)
  assert.equal(writes[0].changed_by, staff)
})

test('the browser endpoint exposes only database credentials and display preferences for a verified user', async () => {
  let account = null
  const { GET } = load('app/auth/session/route', {
    '@/lib/userSettingsServer': { getSettingsAccount: async () => account },
    '@/lib/userSettings': { readAccountTheme: () => 'dark' },
  })
  const request = new Request(origin + '/auth/session', { headers: { 'x-compass-session': '1' } })
  assert.equal((await GET(request)).status, 401)
  account = {
    user: { id: staff, email: 'private@example.invalid' }, direct: { administrator: true },
    database: { token: 'fixture-db-token', expires: 123 },
  }
  assert.equal((await GET(new Request(origin + '/auth/session'))).status, 401)
  const response = await GET(request)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(await response.json(), { token: 'fixture-db-token', expires: 123, id: staff, theme: 'dark' })
})

test('logout requires a same-origin POST and removes both cookies', async () => {
  setup()
  const { POST } = load('app/auth/logout/route', {
    '@/lib/supabaseServer': { createSupabaseServerClient: async () => ({ auth: { signOut: async () => {} } }) },
  })
  const logout = from => POST(new Request(origin + '/auth/logout', { method: 'POST', headers: { origin: from } }))
  assert.equal((await logout('https://other.example')).status, 403)
  const response = await logout(origin)
  assert.equal(response.cookies.get('compass-entra').value, '')
  assert.equal(response.cookies.get('compass-signin').value, '')
})

test('local SSO proves both identities once, encrypts and renews the grant, then disconnects it', async t => {
  const { finish, session } = setup()
  const local = 'http://localhost:3000'
  const email = 'fixture@example.invalid'
  Object.assign(process.env, {
    AUTH_MODE: 'm365-preview', NODE_ENV: 'development', AUTH_APP_URL: local,
    COMPASS_PREVIEW_USER_ID: staff, COMPASS_PREVIEW_LOGIN: email,
    NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon',
  })
  delete process.env.AUTH_MASTER_USER_ID
  delete process.env.ENTRA_ACCOUNT_MAP
  delete process.env.COMPASS_DATABASE_SIGNING_JWK
  const cfg = config.getAuthConfig()
  const files = new Map()
  const disk = {
    async mkdir() {}, async rmdir() {},
    async readFile(name) { return files.get(name) },
    async writeFile(name, value) { files.set(name, value) },
    async rename(temp, name) { files.set(name, files.get(temp)); files.delete(temp) },
    async unlink(name) { files.delete(name) },
  }
  let refreshes = 0
  let signOut
  let passwordChecks = 0
  let lookupError = null
  const verifiedUser = { id: staff, email, email_confirmed_at: 'confirmed', role: 'authenticated' }
  let returnedUser = verifiedUser
  const grant = (access_token, seconds) => ({ data: { session: {
    user: verifiedUser,
    access_token, refresh_token: 'private-refresh-token', expires_at: Math.floor(Date.now()/1000) + seconds,
  } } })
  const client = {
    auth: {
      async getUser(token) {
        assert.equal(token, 'private-new-token')
        return { data: { user: returnedUser }, error: lookupError }
      },
      async signInWithPassword(args) {
        assert.equal(args.email, email)
        passwordChecks++
        return args.password === 'right' ? grant('private-access-token', 60) : { error: true }
      },
      async refreshSession({ refresh_token }) {
        assert.equal(refresh_token, 'private-refresh-token')
        refreshes++
        return grant('private-new-token', 3600)
      },
      admin: { async signOut(token, scope) { signOut = { token, scope } } },
    },
    from: () => ({ select: () => ({ limit: async () => ({ error: null }) }) }),
  }
  const storage = load('lib/previewDatabase', {
    'node:fs/promises': disk, '@supabase/supabase-js': { createClient: () => client },
  })
  for (const [name, fn] of Object.entries(storage)) t.mock.method(fixtures['./previewDatabase'], name, fn)
  const connection = load('app/auth/connection/route', { '@/lib/supabaseServer': {} }).POST
  const attempt = (cookie, password, from = local, disconnect = false) =>
    connection(new NextRequest(local + '/auth/connection' + (disconnect ? '?disconnect=1' : ''), {
      method: 'POST', headers: { host: 'localhost:3000', origin: from, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ password, oid: makeId(9), next: '//example.invalid' }),
    }))
  let idToken
  let forwarded
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).startsWith('https://login.microsoftonline.com/')) return Response.json({ id_token: idToken })
    forwarded = { url: String(url), headers: init.headers }
    return Response.json([{ id: 'test' }], { headers: { 'content-range': '0-0/1' } })
  })
  const login = async (extra = {}) => {
    const { query, request } = await flow(local)
    idToken = await identity(query.get('nonce'), { preferred_username: email, ...extra })
    return finish(request())
  }
  const wrong = await login({ preferred_username: 'other@example.invalid' })
  assert.equal(new URL(wrong.headers.get('location')).searchParams.get('error'), 'account_mismatch')
  const first = await login()
  assert.equal(new URL(first.headers.get('location')).searchParams.get('connect'), '1')
  assert.equal(first.cookies.has(entra.sessionCookie), false)
  const ticket = first.cookies.get(entra.linkCookie).value
  const cookie = entra.linkCookie + '=' + ticket
  assert.equal(await entra.readWorkspaceSession(cfg, ticket), null)
  assert.equal((await attempt(cookie, 'right', 'https://other.invalid')).status, 403)
  assert.equal((await attempt(cookie + 'wrong', 'right')).status, 403)
  assert.equal((await attempt(cookie, 'wrong')).status, 401)
  assert.equal(files.size, 0)
  const connected = await attempt(cookie, 'right')
  assert.deepEqual(await connected.json(), { next: '/quotes/prices?q=private' })
  assert.equal(files.size, 1)
  const saved = [...files.values()][0]
  for (const value of ['private-access-token', 'private-refresh-token', 'right', oid, email]) {
    assert.equal(saved.includes(value), false)
    assert.equal(connected.headers.get('set-cookie').includes(value), false)
  }
  const ticket1 = connected.cookies.get(entra.sessionCookie).value
  assert.equal((await entra.readWorkspaceSession(cfg, ticket1)).role, 'editor')
  const other = await login({ oid: makeId(8) })
  assert.equal(new URL(other.headers.get('location')).searchParams.get('error'), 'different_connection')
  assert.equal(other.cookies.has(entra.sessionCookie), false)
  assert.equal(other.cookies.has(entra.linkCookie), false)
  assert.equal((await login({ groups: [] })).cookies.has(entra.sessionCookie), false)
  const second = await login({ groups: [users] })
  const ticket2 = second.cookies.get(entra.sessionCookie).value
  const direct = await entra.readWorkspaceSession(cfg, ticket2)
  assert.equal(direct.role, 'none')
  assert.equal(refreshes, 1)
  assert.equal(passwordChecks, 2)
  assert.equal(session.dbToken, 'private-new-token')
  assert.equal(session.lookups, 0, 'local login does not use admin.getUserById')
  const settings = load('lib/userSettingsServer', {
    'next/headers': { cookies: async () => ({ get: key => key === entra.sessionCookie ? { value: ticket2 } : undefined }) },
    './compassDatabase': {
      mappedUser: async () => assert.fail('Admin user lookup is unavailable in local SSO'),
      createDatabaseClient: token => ({ token }),
    },
    './marketingImportHelpers': {}, './supabaseServer': {},
  })
  const account = await settings.getSettingsAccount()
  assert.equal(account.user.id, staff)
  assert.equal(account.supabase.token, 'private-new-token')
  const sessionRoute = load('app/auth/session/route', {
    '@/lib/userSettingsServer': settings, '@/lib/userSettings': { readAccountTheme: () => 'dark' },
  }).GET
  const result = await sessionRoute(new Request(local + '/auth/session', { headers: { 'x-compass-session': '1' } }))
  assert.deepEqual(await result.json(), { id: staff, local: true, expires: direct.expires, theme: 'dark' })
  const userCookie = entra.sessionCookie + '=' + ticket2
  const route = load('app/auth/data/route').GET
  const api = (name, from = local) => route(new NextRequest(local + '/auth/data?select=id', {
    headers: { host: 'localhost:3000', origin: from, cookie: userCookie, 'x-compass-data': '1',
      'x-compass-resource': name, authorization: 'forged' },
  }))
  assert.equal((await api('auth/v1/user')).status, 401)
  assert.equal((await api('companies', 'https://other.invalid')).status, 401)
  const data = await api('companies')
  assert.equal(forwarded.url, 'https://fixture.invalid/rest/v1/companies?select=id')
  assert.equal(forwarded.headers.get('authorization'), 'Bearer private-new-token')
  assert.equal(data.headers.get('content-range'), '0-0/1')
  assert.equal(data.headers.has('authorization'), false)
  for (const changes of [{ id: master }, { email: 'another@example.invalid' }, { email_confirmed_at: null },
    { banned_until: '2099-01-01' }, { role: 'anon' }, { is_anonymous: true }, { factors: [{ status: 'verified' }] }]) {
    returnedUser = { ...verifiedUser, ...changes }
    assert.equal(await settings.getSettingsAccount(), null)
    assert.equal((await api('companies')).status, 401)
    assert.equal((await login()).cookies.has(entra.sessionCookie), false)
  }
  returnedUser = verifiedUser
  lookupError = { status: 401 }
  assert.equal(await settings.getSettingsAccount(), null)
  assert.equal((await api('companies')).status, 401)
  assert.equal((await login()).cookies.has(entra.sessionCookie), false)
  lookupError = null
  assert.equal(session.lookups, 0)
  assert.equal((await attempt(userCookie, '', local, true)).status, 303)
  assert.deepEqual(signOut, { token: 'private-new-token', scope: 'local' })
  assert.equal(files.size, 0)
  assert.equal(await entra.readWorkspaceSession(cfg, ticket1), null)
  assert.equal(await entra.readWorkspaceSession(cfg, ticket2), null)
})

test('the browser SDK sends local table and RPC reads through Compass without a database key', async t => {
  const previous = globalThis.window
  globalThis.window = { location: { pathname: '/quotes' } }
  t.after(() => {
    if (previous) globalThis.window = previous
    else delete globalThis.window
  })
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.invalid'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (input === '/auth/session') return Response.json({ local: true, expires: Date.now() / 1000 + 600, id: staff })
    calls.push({ input: String(input), headers: new Headers(options.headers) })
    return Response.json([{ id: 1 }])
  })
  const browser = load('lib/supabaseClient')
  const rows = await browser.supabase.from('companies').select('id').limit(1)
  assert.equal(rows.error, null)
  await browser.supabase.rpc('record_offer_claim', { test: true })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].headers.get('x-compass-resource'), 'companies')
  assert.equal(calls[1].headers.get('x-compass-resource'), 'rpc/record_offer_claim')
  for (const { input, headers } of calls) {
    assert.equal(input.split('?')[0], '/auth/data')
    assert.equal(headers.has('authorization'), false)
    assert.equal(headers.has('apikey'), false)
    assert.equal(headers.get('x-compass-data'), '1')
  }
})
