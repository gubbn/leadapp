import 'server-only'
import { createHmac, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { createClient, type Session, type User } from '@supabase/supabase-js'
import { EncryptJWT, jwtDecrypt } from 'jose'
import { localConnection, type AuthConfig } from './authConfig'
import { uuid } from './authPolicy'
import { databaseKeyPublished, databaseToken } from './compassDatabase'

// A single account on the development machine. The grant is never sent to a browser.
type Grant = {
  oid: string
  binding: string
  access: string
  refresh: string
  expires: number
  until: number
}

const folder = () => join(process.cwd(), 'private', 'entra-preview')
const file = () => join(folder(), 'connection.jwe')
const now = () => Math.floor(Date.now() / 1000)
const project = () => process.env.NEXT_PUBLIC_SUPABASE_URL!
const client = () => createClient(project(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
})

function key(c: AuthConfig) {
  if (!localConnection(c) || c.sessionSecret.length < 32) throw Error('Local connection unavailable')
  return createHmac('sha256', c.sessionSecret)
    .update(JSON.stringify(['compass-preview-v1', c.tenantId, c.clientId, c.localUserId, c.localLogin, project()])).digest()
}

// Separate route bundles can try to rotate the same refresh token concurrently.
async function locked<T>(c: AuthConfig, work: () => Promise<T>): Promise<T> {
  key(c)
  await mkdir(folder(), { recursive: true, mode: 0o700 })
  const lock = join(folder(), 'busy')
  for (let i = 0; ; i++) {
    try {
      await mkdir(lock, { mode: 0o700 })
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || i >= 100) throw e
      await pause(100)
    }
  }
  try { return await work() } finally { await rmdir(lock) }
}

async function read(c: AuthConfig): Promise<Grant | null> {
  const secret = key(c)
  const saved = await readFile(file(), 'utf8').catch(e => {
    if (e.code === 'ENOENT') return null
    throw e
  })
  if (!saved) return null
  const { payload: p } = await jwtDecrypt(saved, secret, {
    issuer: 'compass-local', audience: c.localUserId, keyManagementAlgorithms: ['dir'],
    contentEncryptionAlgorithms: ['A256GCM'],
  })
  if (!uuid(p.oid) || !uuid(p.binding) || typeof p.access !== 'string' || typeof p.refresh !== 'string' ||
    typeof p.expires !== 'number' || typeof p.until !== 'number') throw Error('Invalid local connection')
  return { oid: uuid(p.oid), binding: uuid(p.binding), access: p.access, refresh: p.refresh, expires: p.expires, until: p.until }
}

async function save(c: AuthConfig, grant: Grant) {
  const sealed = await new EncryptJWT({ ...grant }).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer('compass-local').setAudience(c.localUserId).setIssuedAt().encrypt(key(c))
  const temp = join(folder(), randomUUID() + '.tmp')
  await writeFile(temp, sealed, { mode: 0o600, flag: 'wx' })
  await rename(temp, file())
}

function eligible(c: AuthConfig, user: User | null): user is User {
  return Boolean(user && user.id === c.localUserId && user.email_confirmed_at && !user.is_anonymous &&
    user.email?.toLowerCase() === c.localLogin && user.role === 'authenticated' &&
    !(user.banned_until && Date.parse(user.banned_until) > Date.now()) &&
    !user.factors?.some(f => f.status === 'verified'))
}

function matches(c: AuthConfig, session: Session | null): session is Session {
  return Boolean(session && eligible(c, session.user) && session.expires_at && session.expires_at > now() &&
    session.access_token && session.refresh_token)
}

export async function localBinding(c: AuthConfig, oid: string) {
  const grant = await read(c)
  if (!grant) return null
  if (grant.oid !== oid) return 'different'
  return grant.until > now() ? grant.binding : null
}

export async function connectLocal(c: AuthConfig, oid: string, password: string) {
  if (!uuid(oid) || !password) return null
  return locked(c, async () => {
    const previous = await read(c)
    if (previous && previous.oid !== oid) return null
    const db = client()
    const { data, error } = await db.auth.signInWithPassword({ email: c.localLogin, password })
    if (error || !matches(c, data.session)) {
      if (data?.session) await db.auth.signOut({ scope: 'local' })
      return null
    }
    const session = data.session
    const { error: denied } = await db.from('companies').select('id').limit(0)
    if (denied) {
      await db.auth.signOut({ scope: 'local' })
      throw Error('Database unavailable')
    }
    const binding = randomUUID()
    await save(c, { oid, binding, refresh: session.refresh_token, access: session.access_token,
      expires: session.expires_at!, until: now() + 30 * 86400 })
    return binding
  })
}

async function localDatabaseToken(c: AuthConfig, oid: string, binding: string) {
  const current = async () => {
    const grant = await read(c)
    if (!grant || grant.oid !== oid || grant.binding !== binding || grant.until <= now()) return null
    return grant
  }
  const token = (g: Grant) => ({ token: g.access, expires: Math.min(g.expires, g.until) })
  const grant = await current()
  if (!grant) return null
  if (grant.expires > now() + 90) return token(grant)
  return locked(c, async () => {
    const latest = await current()
    if (!latest) return null
    if (latest.expires > now() + 90) return token(latest)
    const { data, error } = await client().auth.refreshSession({ refresh_token: latest.refresh })
    if (error || !matches(c, data.session)) return null
    const renewed = { ...latest, refresh: data.session.refresh_token, access: data.session.access_token, expires: data.session.expires_at! }
    await save(c, renewed)
    return token(renewed)
  })
}

// Local SSO already has a user-scoped database session. Revalidate it with
// Supabase Auth before accepting it, without depending on a project admin key.
export async function localAccount(c: AuthConfig, oid: string, binding: string,
  workspace?: { id: string; administrator: boolean; expires: number }) {
  const database = await localDatabaseToken(c, oid, binding)
  if (!database) return null
  const { data, error } = await client().auth.getUser(database.token)
  if (error || !eligible(c, data.user)) return null
  // Only a verified Microsoft session can add the admin claim. A linked
  // password session alone continues to have ordinary staff permissions.
  if (workspace?.administrator && workspace.id === data.user.id && process.env.COMPASS_DATABASE_SIGNING_JWK &&
    await databaseKeyPublished()) {
    const signed = await databaseToken(data.user.id, Math.min(workspace.expires, database.expires), true)
    return { user: data.user, database: signed }
  }
  return { user: data.user, database }
}

export async function disconnectLocal(c: AuthConfig, oid: string, binding: string) {
  return locked(c, async () => {
    const grant = await read(c)
    if (!grant || grant.oid !== oid || grant.binding !== binding) return false
    // Only this database session is signed out. Remove the local copy even if it already expired.
    await client().auth.admin.signOut(grant.access, 'local').catch(() => null)
    await unlink(file())
    return true
  })
}
