import { formatCurrency } from '@/lib/crm'
import type { revenueTotals } from '@/lib/customerRevenue'

const money = (pence: number | null) => pence === null ? '—' : formatCurrency(pence / 100, 2)

export default function RevenueTotals({ total }: { total: ReturnType<typeof revenueTotals> }) {
  const metrics = [
    ['Customer charges', money(total.charge)], ['Direct spend', money(total.cost)],
    ['Gross profit', money(total.profit)], ['Gross margin', total.margin],
  ]
  return <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
    {metrics.map(([label, value], i) => <div key={label} className={'rounded-xl p-4 ' + (i < 2 || total.profit === null ? 'bg-stone-50' :
      total.profit < 0 ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900')}>
      <dt className="text-xs font-bold">{label}</dt>
      <dd className="mt-1 wrap-anywhere text-xl font-black tracking-tight tabular-nums">{value}</dd>
    </div>)}
  </dl>
}
