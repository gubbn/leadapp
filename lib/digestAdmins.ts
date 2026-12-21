import 'server-only'

import { getAuthConfig, microsoftAvailable } from './authConfig'
import { staffLinks, uuid } from './authPolicy'
import { getGraphAccessToken } from './m365Graph'
import { verifiedDigestEmail } from './userSettingsServer'
import type { DigestClient } from './customerDigestServer'

// A scheduled digest has no interactive Microsoft session. Recheck the direct
// membership of the configured admin group and use only immutable staff mappings.
export async function weeklyAdminIds(): Promise<Set<string> | null> {
  try {
    const config = getAuthConfig()
    const group = config.groups.administrators
    const links = staffLinks(process.env.ENTRA_ACCOUNT_MAP, config.masterUserId)
    if (!links || !group || !microsoftAvailable(config) || config.tenantId !== uuid(process.env.M365_TENANT_ID)) return null
    const signal = AbortSignal.timeout(6500)
    const token = await getGraphAccessToken(signal)
    const endpoint = 'https://graph.microsoft.com/v1.0/groups/' + group + '/members'
    const ids = new Set<string>()
    let url = endpoint + '?$select=id'
    while (url) {
      const page = new URL(url)
      if (page.origin + page.pathname !== endpoint) return null
      const response = await fetch(page, {
        headers: { Authorization: 'Bearer ' + token }, signal, cache: 'no-store', redirect: 'error',
      })
      if (!response.ok) return null
      const data = await response.json()
      if (!Array.isArray(data?.value)) return null
      for (const member of data.value) {
        const id = links.get(uuid(member?.id))
        if (id) ids.add(id)
      }
      url = data['@odata.nextLink'] ?? ''
    }
    return ids
  } catch {
    return null
  }
}

// Also resolve the legacy weekly destination through an active, verified staff
// account. Merely subscribing or configuring an address never grants admin data.
export async function expiryRecipients(client: DigestClient) {
  const ids = await weeklyAdminIds()
  const emails = new Set<string>()
  if (!ids) {
    console.error('Compass could not verify Microsoft administrator membership. Weekly product reminders omitted.')
    return emails
  }
  for (const id of ids) {
    try {
      const { data, error } = await client.auth.admin.getUserById(id)
      const user = data?.user
      if (error || !user || user.id !== id || user.role !== 'authenticated' || user.is_anonymous) continue
      const email = verifiedDigestEmail(user)
      if (email) emails.add(email)
    } catch {
      // A lookup failure must not grant access or interrupt unrelated mail.
      continue
    }
  }
  return emails
}
