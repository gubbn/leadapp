import 'server-only'

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { QuoteTerms } from './quoteBuilder'
import { createSupabaseAdminClient } from './supabaseAdmin'

const columns = 'id,revision,name,body'
const directory = join(process.cwd(), 'private', 'quote-terms')

function database() {
  // Keep local development independent of the live team's wording.
  if (!process.env.VERCEL && process.env.NODE_ENV === 'development' &&
    process.env.QUOTE_PRICE_STORE !== 'supabase') return null
  const db = createSupabaseAdminClient()
  if (!db) throw Error('Terms database unavailable')
  return db
}

async function localLibrary() {
  const files = await readdir(directory).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const version = Math.max(0, ...files.filter(f => /^[1-9]\d*\.json$/.test(f)).map(f => Number.parseInt(f, 10)))
  const variants: QuoteTerms[] = version ? JSON.parse(await readFile(join(directory, version + '.json'), 'utf8')) : []
  return { version, variants }
}

export async function getTerms(): Promise<QuoteTerms[]> {
  const db = database()
  if (!db) return (await localLibrary()).variants.sort((a, b) => a.name.localeCompare(b.name))
  const { data, error } = await db.from('quote_terms').select(columns).order('name')
  if (error) throw Error('Cannot read terms')
  return data
}

export async function saveTerms(fields: Pick<QuoteTerms, 'name' | 'body'>, userId: string, current?: QuoteTerms):
  Promise<QuoteTerms | 'duplicate' | 'conflict'> {
  const db = database()
  const revision = (current?.revision ?? 0) + 1
  if (db) {
    const table = db.from('quote_terms')
    const values = { ...fields, revision, updated_by: userId, updated_at: new Date().toISOString() }
    const query = current
      ? table.update(values).eq('id', current.id).eq('revision', current.revision)
      : table.insert(values)
    const { data, error } = await query.select(columns).maybeSingle<QuoteTerms>()
    if (error?.code === '23505') return 'duplicate'
    if (error) throw Error('Cannot save terms')
    return data ?? 'conflict'
  }

  const { version, variants } = await localLibrary()
  if (current && !variants.some(v => v.id === current.id && v.revision === current.revision)) return 'conflict'
  if (variants.some(v => v.id !== current?.id && v.name.toLowerCase() === fields.name.toLowerCase())) return 'duplicate'
  const next = { ...fields, revision, id: current?.id ?? randomUUID() }
  const updated = [...variants.filter(v => v.id !== next.id), next]
  await mkdir(directory, { recursive: true, mode: 0o700 })
  try {
    await writeFile(join(directory, version + 1 + '.json'), JSON.stringify(updated), { flag: 'wx', mode: 0o600 })
    return next
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'conflict'
    throw error
  }
}
