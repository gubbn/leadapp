// Keep the stored value compatible with existing company and campaign records.
export const noFurtherContact = 'No further contact'

export function cleanOutcome(value: string) {
  const key = value.trim().toLowerCase().replaceAll('_', ' ')
  return key === 'no further contact' || key === 'no-further-contact' ? 'negative' : key
}

export function outcomeLabel(value: string) {
  return cleanOutcome(value) === 'negative' ? noFurtherContact : value
}
