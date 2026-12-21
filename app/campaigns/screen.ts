import { campaignPreferences, type Decision, type Target } from './preferences'

export async function screenTargets(targets: Target[]) {
  const results: Decision[] = []
  for (let offset = 0; offset < targets.length; offset += 100) {
    const batch = targets.slice(offset, offset + 100)
    const response = await campaignPreferences(batch)
    if (response.error || response.results.length !== batch.length) throw Error(response.error || 'Could not verify every recipient.')
    results.push(...response.results)
  }
  return results
}

export async function eligibleRows<T extends Target>(rows: T[]) {
  const checks = await screenTargets(rows)
  return rows.filter((_, index) => checks[index].eligible)
}
