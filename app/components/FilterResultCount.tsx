type Props = {
  count: number
  status: 'loading' | 'ready' | 'error'
}

export default function FilterResultCount({ count, status }: Props) {
  return (
    <span role="status" aria-atomic="true"
      className="inline-flex rounded-full bg-stone-950 px-3 py-1 text-sm font-bold tabular-nums text-white">
      {status === 'loading' ? 'Loading…' : status === 'error' ? 'Count unavailable'
        : `${count.toLocaleString('en-GB')} ${count === 1 ? 'result' : 'results'}`}
    </span>
  )
}
