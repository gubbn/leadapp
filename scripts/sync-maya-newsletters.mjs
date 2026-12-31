// Local Windows task only. Never load mailbox credentials in the Compass web app.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'
import { approvalSQL, approvalWindows, startState, syncNewsletters } from './maya-newsletters.mjs'

const ref = 'dyrmqwjpwfisoauxwrny'
const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const fields = 'id,subject,isDraft,from,sentDateTime,toRecipients,ccRecipients,bccRecipients,internetMessageHeaders'
const read = path => JSON.parse(readFileSync(path, 'utf8'))

// The only Graph operation is GET on this specific mailbox's Sent Items.
// Never forward credentials to a redirect or a different pagination endpoint.
export async function* sentItems({ target, token, start, end, request = fetch }) {
  if (!guid.test(target)) throw Error('Invalid mailbox')
  const endpoint = 'https://graph.microsoft.com/v1.0/users/' + target + '/mailFolders/sentitems/messages'
  const filter = 'sentDateTime ge ' + new Date(start).toISOString() + ' and sentDateTime lt ' + new Date(end).toISOString()
  let url = endpoint + '?' + new URLSearchParams({ $filter: filter, $select: fields, $top: '100' })
  const pages = new Set()
  while (url) {
    const next = new URL(url)
    if (next.origin + next.pathname !== endpoint || next.username || next.password || pages.has(url)) {
      throw Error('Invalid Sent Items page')
    }
    pages.add(url)
    const response = await request(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(25000),
      headers: { Authorization: 'Bearer ' + token, Prefer: 'IdType="ImmutableId"' },
    })
    if (!response.ok) throw Error('Cannot read Sent Items')
    const result = await response.json()
    if (!Array.isArray(result.value)) throw Error('Incomplete Sent Items page')
    yield* result.value
    url = result['@odata.nextLink']
  }
}

function invoke(cwd, program, args, input, env = process.env) {
  const result = spawnSync(program, args, {
    cwd, input, env, encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 4194304,
  })
  if (result.error || result.status !== 0) throw Error('Check connection')
  return JSON.parse(result.stdout)
}

function readHQ(root) {
  // Pass only the application login to the private Docker database, never in argv.
  const { HQ_APP_PASSWORD } = parseEnv(readFileSync(join(root, '.env'), 'utf8'))
  if (!HQ_APP_PASSWORD) throw Error('Missing HQ setup')
  return invoke(root, join(process.env.ProgramFiles, 'Docker/Docker/resources/bin/docker.exe'), [
    'compose', 'exec', '-T', '-e', 'PGPASSWORD', 'hq-db', 'psql',
    '-X', '-w', '-Aqt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'hq_app', '-d', 'postgres',
  ], approvalSQL, { ...process.env, PGPASSWORD: HQ_APP_PASSWORD })
}

function readerToken(root, pair) {
  // HQ's helper checks the current tenant, certificate, mailbox and read identity.
  const session = invoke(root, join(process.env.ProgramFiles, 'PowerShell/7/pwsh.exe'), [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-File', join(root, 'scripts/BenMailSession.ps1'),
  ], JSON.stringify({ kind: 'Replies', app: pair.Replies.app, target: pair.target }))
  if (typeof session.access !== 'string' || session.access.length < 100) throw Error('Check reader')
  return session.access
}

async function compass(root) {
  const link = read(fileURLToPath(new URL('../supabase/.temp/linked-project.json', import.meta.url)))
  if (link.name !== 'Compass' || link.ref !== ref) throw Error('Check linked project')
  const { queryArgs, resultRows } = await import(pathToFileURL(join(root, 'scripts/ben-db.mjs')).href)
  return (sql, write = false) => {
    const rows = resultRows(invoke(root, process.execPath, queryArgs(ref, write), sql))
    if (rows.length !== 1) throw Error('Invalid Compass response')
    return rows[0]
  }
}

async function main(mode) {
  if (!['--check', '--start-from-now', '--run'].includes(mode) || process.argv.length !== 3) {
    console.error('Use --check for a read-only connection test.')
    process.exitCode = 1
    return
  }
  let stage = 'HQ connection'
  try {
    const root = join(process.env.USERPROFILE, 'Documents/ChatGPT/Work/HQ')
    const folder = join(process.env.LOCALAPPDATA, 'Compass')
    const path = join(folder, 'maya-newsletters.json')
    const pair = read(join(root, '.local/ben-mail.json'))
    if (!pair.verified || !guid.test(pair.target) || !guid.test(pair.Replies.app) ||
        pair.Replies.app === pair.Sender.app) throw Error('Verify Marketing setup')
    const target = pair.target
    const now = Date.now()
    const hq = readHQ(root)
    const messages = (start, end) => {
      stage = 'Marketing Sent Items'
      return sentItems({ target, token: readerToken(root, pair), start, end })
    }
    stage = 'linked Compass project'
    const query = await compass(root)

    if (mode !== '--run') {
      stage = 'HQ newsletter approvals'
      const { paused, windows } = approvalWindows(hq)
      // Empty time range exercises the real folder, filter and field selection
      // without downloading historical messages or submitting a write query.
      for await (const item of messages(now, now)) {
        if (item) throw Error('Unexpected Sent Items response')
      }
      stage = 'Compass date fields'
      const columns = query("select count(*)::int as fields from information_schema.columns where table_schema = 'public' " +
        "and table_name in ('companies','contacts') and column_name = 'maya_last_contact_date' and data_type = 'date'")
      if (columns.fields !== 2) throw Error('Missing fields')
      console.log('Read-only checks passed for HQ, Marketing Sent Items and both Compass dates.',
        { paused, activeApprovals: windows.filter(a => a.start <= now && a.end > now).length })
      if (mode === '--start-from-now') {
        stage = 'new local checkpoint (an existing checkpoint cannot be overwritten)'
        mkdirSync(folder, { recursive: true })
        writeFileSync(path, JSON.stringify(startState(target, Date.now())), { flag: 'wx' })
      }
      return
    }

    stage = 'local checkpoint and HQ approvals'
    const result = await syncNewsletters({
      state: read(path), target, now, hq, messages,
      update: sql => {
        stage = 'Compass date update'
        return query(sql, true)
      },
    })
    if (result.paused) {
      console.log('HQ or Maya paused. Checkpoint unchanged.')
      return
    }
    stage = 'checkpoint save'
    writeFileSync(path + '.tmp', JSON.stringify({ ...result.state, counts: result.counts }))
    renameSync(path + '.tmp', path)
    console.log('Maya newsletter sync complete.', result.counts)
  } catch {
    // Never echo a subprocess error, response body, credential or recipient.
    console.error('Maya newsletter sync stopped. Check ' + stage + '.')
    process.exitCode = 1
  }
}

if (import.meta.main) await main(process.argv[2])
