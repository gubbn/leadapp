import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { formatShortDate } from '@/lib/crm'
import { leadTag, loadDailyLeads, type DailyLeadCount } from '@/lib/dailyLeads'
import { supabase } from '@/lib/supabaseClient'
import { addDays } from '@/lib/todayActions'
import { warrantyToday as londonDate } from '@/lib/warrantyImportHelpers'

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const ukTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
const buttonStyle = 'rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-bold hover:bg-stone-50 disabled:opacity-40'

export default function DailyLeadReport() {
  const today = londonDate()
  const [endDate, setEndDate] = useState(today)
  const [days, setDays] = useState<DailyLeadCount[] | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const selectedDay = days?.find(day => day.date === selectedDate)
  const selectedButton = useRef<HTMLButtonElement>(null)
  const details = useRef<HTMLElement>(null)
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

  useEffect(() => {
    if (selectedDay) details.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedDay])

  function showPeriod(end: string) {
    setDays(null)
    setFailed(false)
    setEndDate(end)
    if (end === endDate) setRevision(current => current + 1)
    else setSelectedDate(null)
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
            Select a day to see companies currently tagged {leadTag} that were added that day in UK time.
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
        <div className="mt-4 grid grid-cols-7 gap-1 sm:gap-3">
          {days.map(({ date, count }) => {
            const day = new Date(date + 'T00:00:00Z')
            const selected = date === selectedDate
            return (
              <button key={date} type="button" ref={selected ? selectedButton : null}
                aria-expanded={selected} aria-controls="daily-lead-details"
                aria-label={`${weekday.format(day)} ${formatShortDate(date)}, ${count} ${count === 1 ? 'lead' : 'leads'}`}
                onClick={() => setSelectedDate(selected ? null : date)}
                className="group min-w-0 rounded-xl pb-2 text-center transition hover:bg-stone-50 aria-expanded:bg-red-50 aria-expanded:ring-1 aria-expanded:ring-red-300 focus-visible:outline-2 focus-visible:outline-red-600">
                <span className="flex h-28 flex-col items-center justify-end gap-1 text-sm font-black tabular-nums text-stone-950">
                  {count}
                  <span aria-hidden="true" className="w-2/3 max-w-16 rounded-t-md bg-red-500 group-hover:bg-red-600 group-aria-expanded:bg-red-700"
                    style={{ height: `${count / peak * 75}%` }} />
                </span>
                <time dateTime={date} className={`block border-t border-stone-200 pt-2 text-xs font-bold group-hover:underline ${date === today || selected ? 'text-red-700' : 'text-stone-600'}`}>
                  {weekday.format(day)}
                  <span className="mt-0.5 block text-[11px] font-medium sm:text-xs">{shortDate.format(day)}</span>
                </time>
              </button>
            )
          })}
        </div>
      )}
      <div id="daily-lead-details">
        {selectedDay && (
          <section key={selectedDay.date} ref={details} aria-labelledby="daily-lead-heading"
            className="mt-4 scroll-mb-4 overflow-hidden rounded-xl border border-stone-200">
            <div className="flex items-center justify-between gap-3 bg-stone-50 px-4 py-3">
              <h3 id="daily-lead-heading" className="text-sm font-black text-stone-950">
                {selectedDay.count} {selectedDay.count === 1 ? 'lead' : 'leads'} added on {formatShortDate(selectedDay.date)}
              </h3>
              <button type="button" className="text-sm font-bold text-stone-600 hover:underline"
                onClick={() => {
                  selectedButton.current?.focus()
                  setSelectedDate(null)
                }}>Close</button>
            </div>
            {selectedDay.count === 0 ? (
              <p className="p-4 text-sm text-stone-600">No leads tagged {leadTag} were added on this day.</p>
            ) : (
              <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto">
                {selectedDay.leads.map(lead => (
                  <li key={lead.id}>
                    <Link href={`/companies/${lead.id}`} prefetch={false}
                      className="group flex items-center gap-3 px-4 py-3 text-sm hover:bg-stone-50 focus-visible:outline-offset-[-2px]">
                      <time dateTime={lead.createdAt} className="shrink-0 tabular-nums text-stone-600">
                        {ukTime.format(new Date(lead.createdAt))}
                      </time>
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        <span className="font-bold text-stone-950 group-hover:underline">{lead.name}</span>
                        {lead.location && <span className="block text-xs text-stone-600 sm:ml-2 sm:inline">{lead.location}</span>}
                      </span>
                      <span aria-hidden="true" className="font-bold text-red-600">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </section>
  )
}
