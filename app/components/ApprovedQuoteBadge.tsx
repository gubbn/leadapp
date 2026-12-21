import { Check } from 'lucide-react'

export default function ApprovedQuoteBadge({ status }: { status: string }) {
  if (status !== 'won') return null
  return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
    <Check size={13} strokeWidth={3} aria-hidden /> Approved
  </span>
}
