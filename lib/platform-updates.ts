import 'server-only'

// Add releases at the top with their release date and the changes visible to administrators.
export const updates = [
  {
    date: '2026-12-28',
    type: 'Security',
    title: 'Updated Compass and its file processing tools',
    description: 'Updated Next.js, React, image processing and the CSV parser used for imports. Refreshed supporting build and validation packages.',
  },
  {
    date: '2026-12-28',
    type: 'Administration',
    title: 'Added a platform update log',
    description: 'Administrators can open the update log from the Compass footer to review changes in one place.',
  },
  {
    date: '2026-12-22',
    type: 'Access',
    title: 'Restricted internal companies to administrators',
    description: 'Administrators can track internal product expiries. Internal company records are excluded from ordinary staff views.',
  },
  {
    date: '2026-12-21',
    type: 'Revenue',
    title: 'Added customer revenue reporting',
    description: 'Customer profiles now show revenue and 12-month values. Administrators can rank customers by monthly profit and record one-off revenue.',
  },
  {
    date: '2026-12-21',
    type: 'Quotes',
    title: 'Made products easier to reuse',
    description: 'Quote and revenue forms can reuse items from the price list and earlier quotes. Approved quote items can be tracked in customer revenue.',
  },
] as const
