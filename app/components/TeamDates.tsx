import { formatShortDate } from '@/lib/crm'

export default function TeamDates({ ben, maya }: { ben?: string | null; maya?: string | null }) {
  if (!ben && !maya) return null
  return (
    <span className="mt-1 block text-xs font-medium leading-5 text-stone-600">
      {ben && <span className="block">Ben · {formatShortDate(ben)}</span>}
      {maya && <span className="block">Maya · {formatShortDate(maya)}</span>}
    </span>
  )
}
