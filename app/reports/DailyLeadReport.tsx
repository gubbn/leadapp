import { useEffect, useState } from 'react'
import { formatShortDate } from '@/lib/crm'
import { leadTag, loadDailyLeads, type DailyLeadCount } from '@/lib/dailyLeads'
import { supabase } from '@/lib/supabaseClient'
import { addDays } from '@/lib/todayActions'
import { warrantyToday as londonDate } from '@/lib/warrantyImportHelpers'

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const buttonStyle = 'rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-bold hover:bg-stone-50 disabled:opacity-40'

export default function DailyLeadReport() {
  const today = londonDate()
  const [endDate, setEndDate] = useState(today)
  const [days, setDays] = useState<DailyLeadCount[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    loadDailyLeads(supabase, endDate, signal).then(
      result => { if (!signal.aborted) setDays(result) },
      () => { if (!signal.aborted) setFailed(true) },
    )
    return () => controller.abort()
  }, [endDate, revision])

  function showPeriod(end: string) {
    setDays(null)
    setFailed(false)
    setEndDate(end)
    if (end === endDate) setRevision(current => current + 1)
  }

  const total = days?.reduce((sum, day) => sum + day.count, 0)
  const peak = Math.max(1, ...(days ?? []).map(day => day.count))

  return (
    <section aria-labelledby="daily-leads" className="my-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="daily-leads" className="flex items-center gap-2 text-xl font-black text-stone-950">
            Daily leads added
            <span className="rounded-full bg-red-50 px-3 py-1 text-sm text-red-700">{leadTag}</span>
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Each company currently tagged {leadTag} counts once on its creation date in UK time.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonStyle} onClick={() => showPeriod(addDays(endDate, -7))}>← Previous 7 days</button>
          <button type="button" className={buttonStyle} disabled={endDate >= today} onClick={() => showPeriod(addDays(endDate, 7))}>Next 7 days →</button>
          <button type="button" className={buttonStyle} onClick={() => showPeriod(today)}>{endDate === today ? 'Refresh' : 'Today'}</button>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-baseline justify-between gap-2 border-t border-stone-100 pt-4 text-sm font-bold">
        <p>{formatShortDate(addDays(endDate, -6))} – {formatShortDate(endDate)}</p>
        <p role="status" className="text-stone-600">
          {total !== undefined ? <>7-day total <strong className="ml-1 text-xl text-stone-950">{total}</strong></> :
            failed ? 'Could not load daily leads.' : 'Loading daily leads…'}
        </p>
      </div>
      {failed ? (
        <button type="button" className="mt-3 text-sm font-bold text-red-700" onClick={() => showPeriod(endDate)}>Try again</button>
      ) : days && (
        <dl className="mt-4 grid grid-cols-7 gap-1 sm:gap-3">
          {days.map(({ date, count }) => {
            const day = new Date(date + 'T00:00:00Z')
            return (
              <div key={date} className="flex min-w-0 flex-col-reverse text-center">
                <dt className="border-t border-stone-200 pt-2 text-xs font-bold text-stone-600">
                  <time dateTime={date} className={date === today ? 'text-red-700' : ''}>
                    {weekday.format(day)}
                    <span className="mt-0.5 block text-[11px] font-medium sm:text-xs">{shortDate.format(day)}</span>
                  </time>
                </dt>
                <dd className="flex h-28 flex-col items-center justify-end gap-1 text-sm font-black tabular-nums text-stone-950">
                  {count}
                  <div aria-hidden="true" className="w-2/3 max-w-16 rounded-t-md bg-red-500"
                    style={{ height: `${count / peak * 75}%` }} />
                </dd>
              </div>
            )
          })}
        </dl>
      )}
    </section>
  )
}
