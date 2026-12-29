import 'server-only'

// Add releases at the top with their release date and the changes visible to administrators.
export const updates = [
  {
    date: '2026-12-29',
    type: 'Quotes',
    title: 'Added profit margins to quotes',
    description: 'Administrators can see the first-bill margin in the quote register and on each quote. The builder shows margins for individual items and billing periods. Customer quotes and PDFs exclude these figures.',
  },
  {
    date: '2026-12-29',
    type: 'Navigation',
    title: 'Updated page headings and sign-in text',
    description: 'Page titles and menu descriptions now name the records and tasks on each page. The sign-in page has fewer instructions. Access permissions are unchanged.',
  },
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
