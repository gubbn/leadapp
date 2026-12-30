import { useCallback, useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { formatContactTime, loadContactedPeople, type ContactAgent, type ContactedPerson, type ContactSelection } from '@/lib/teamContacts'

const channels: Record<string, string> = { email: 'Email sent', call: 'Call completed', meeting: 'Meeting held' }

export default function PeopleContacted({ month, label, onRefresh }: { month: string; label: string; onRefresh: () => void }) {
  const [counts, setCounts] = useState<Record<string, number> | null>()
  const [selected, setSelected] = useState<ContactAgent | null>(null)
  const [revision, setRevision] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const { data, error } = await supabase.rpc('team_contact_counts', { p_month: month + '-01' }).abortSignal(signal)
      if (!signal.aborted) setCounts(error ? null : Object.fromEntries(
        (data ?? []).map((row: { agent: string; people: number }) => [row.agent, row.people]),
      ))
    }
    void load()
    return () => controller.abort()
  }, [month, revision])

  const updateCount = useCallback((count: number) => {
    // Activity may have been logged since the initial count loaded.
    if (selected) setCounts(current => current && { ...current, [selected]: count })
  }, [selected])

  function refresh() {
    onRefresh()
    setCounts(undefined)
    setRevision(value => value + 1)
  }

  function close() {
    trigger.current?.focus()
    setSelected(null)
  }

  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-emerald-100 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-emerald-50 px-4 py-3 font-bold text-emerald-900">
        {counts ? <>
          <span>People contacted this month</span>
          {(['Ben', 'Maya'] as const).map(agent => {
            const count = counts[agent] ?? 0
            if (agent === 'Maya' && !count) return null
            const active = selected === agent
            return (
              <button key={agent} type="button" ref={active ? trigger : null}
                aria-expanded={active} aria-controls={panelId}
                aria-label={`${agent} · ${count} ${count === 1 ? 'person' : 'people'} contacted in ${label}`}
                onClick={() => setSelected(active ? null : agent)}
                className="group inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 tabular-nums hover:border-emerald-500 focus-visible:outline-2 focus-visible:outline-emerald-700 aria-expanded:bg-emerald-900 aria-expanded:text-white">
                {agent === 'Maya' ? 'Maya history' : agent} · {count}
                <ChevronDown aria-hidden="true" className="h-4 w-4 group-aria-expanded:rotate-180" />
              </button>
            )
          })}
          <span className="text-xs font-medium">Select a count to see each person and their activity.</span>
        </> : <span role="status">{counts === null ? 'Contact sync unavailable.' : 'Loading confirmed contacts…'}</span>}
        <button type="button" className="ml-auto text-xs underline" disabled={counts === undefined}
          onClick={refresh}>Refresh contacts</button>
      </div>
      <div id={panelId}>
        {selected && counts && (
          <ContactDetails key={selected} selection={selected} month={month} label={label}
            onCount={updateCount} onClose={close} onRefresh={refresh} />
        )}
      </div>
    </div>
  )
}

type DetailProps = {
  selection: ContactSelection
  month: string
  label: string
  expectedCount?: number
  onCount?: (count: number) => void
  onClose: () => void
  onRefresh: () => void
}

export function ContactDetails({ selection, month, label, expectedCount, onCount, onClose, onRefresh }: DetailProps) {
  const [people, setPeople] = useState<ContactedPerson[] | null>()
  const titleId = useId()
  const metric = selection === 'contacts' ? 'first contacts' : selection === 'followUps' ? 'follow-ups' : null
  const total = people?.reduce((sum, person) => sum + person.activities.length, 0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    loadContactedPeople(supabase, month, selection, signal).then(result => {
      if (signal.aborted) return
      setPeople(result)
      onCount?.(result.length)
    }, () => { if (!signal.aborted) setPeople(null) })
    return () => controller.abort()
  }, [month, selection, onCount])

  return (
    <section aria-labelledby={titleId} onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <div className="flex items-center justify-between gap-4 border-b border-stone-100 px-4 py-3">
        <div>
          <h3 id={titleId} className="font-black text-stone-950">
            {metric ? `Ben’s ${metric}` : `People contacted by ${selection}`} · {label}
          </h3>
          <p className="mt-1 text-xs text-stone-600">
            {selection === 'followUps' && people && (
              <strong>{total} {total === 1 ? 'follow-up' : 'follow-ups'} with {people.length} {people.length === 1 ? 'person' : 'people'} · </strong>
            )}
            Most recent first · UK dates and times where recorded
          </p>
        </div>
        <button type="button" className="py-2 text-xs font-bold text-stone-600 hover:underline" onClick={onClose}>Close</button>
      </div>
      {expectedCount !== undefined && total !== undefined && expectedCount !== total && (
        <p role="status" className="bg-amber-50 px-4 py-2 text-xs text-amber-900">
          This list differs from the Scorecard total.{' '}
          <button type="button" className="font-bold underline" onClick={onRefresh}>Refresh contacts</button>
        </p>
      )}
      {people === undefined ? <p role="status" className="p-4">Loading activity…</p>
        : people === null ? <p role="alert" className="p-4 text-red-700">
          Could not load contact activity. <button type="button" onClick={onRefresh} className="font-bold underline">Try again</button>
        </p>
          : !people.length ? <p className="p-4 text-stone-600">
            {metric ? `No ${metric} recorded for Ben in ${label}.` : `No contacts recorded for ${selection} in ${label}.`}
          </p> : <ContactList people={people} />}
    </section>
  )
}

function ContactList({ people }: { people: ContactedPerson[] }) {
  return (
    <ul className="max-h-96 divide-y divide-stone-200 overflow-y-auto" tabIndex={0} aria-label="Contact activity by person">
      {people.map(person => (
        <li key={person.id} className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-5">
          <div className="wrap-anywhere">
            <p className="font-bold text-stone-950">{person.name}</p>
            {person.email && <p className="mt-0.5 text-xs text-stone-600">{person.email}</p>}
          </div>
          <ul className="min-w-0 space-y-2">
            {person.activities.map(activity => (
              <li key={activity.id} className="grid gap-x-3 gap-y-1 text-xs text-stone-600 sm:grid-cols-[10rem_7rem_1fr]">
                <time className="font-bold tabular-nums text-stone-800" dateTime={activity.occurred_at}>{formatContactTime(activity.occurred_at)}</time>
                <span>{channels[activity.activity_type] ?? activity.activity_type}</span>
                {activity.companies && (
                  <Link href={`/companies/${activity.companies.id}`} prefetch={false} target="_blank" rel="noopener noreferrer"
                    className="font-bold wrap-anywhere text-emerald-800 underline underline-offset-2 hover:text-emerald-950">
                    {activity.companies.company_name?.trim() || 'Open company'}<span className="sr-only"> (opens in a new tab)</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}
