import 'server-only'

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getSettingsAccount } from './userSettingsServer'
import { priceRole } from './priceList'

async function permissions() {
  try {
    const body = process.env.QUOTE_PRICE_ACCESS ?? await readFile(join(process.cwd(), 'private', 'price-access.json'), 'utf8')
    return JSON.parse(body)
  } catch {
    return null
  }
}

export async function quoteAccount() {
  const account = await getSettingsAccount()
  return account ? quotePermissions(account) : null
}

export async function quotePermissions(account: NonNullable<Awaited<ReturnType<typeof getSettingsAccount>>>) {
  const access = await permissions()
  // Entra roles are authoritative, including an explicit lack of pricing access.
  const role = account.direct?.role ?? priceRole(account.user, access)
  const administrator = account.direct?.administrator === true
  return {
    userId: account.user.id, role, canDelete: role === 'editor' && administrator,
    canManageTerms: administrator, canManageProfit: administrator,
    canBuild: role !== 'none' || access?.restrictBuilder !== true,
  }
}
