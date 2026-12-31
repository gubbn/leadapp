type DirectoryError = { message: string; code?: string }
type Page<T> = { data: T[] | null; error: DirectoryError | null; count: number | null }

// Both directories filter in memory. Read every page in stable order before
// showing a result count, including when the API returns a smaller batch.
export async function loadDirectoryRows<T>(
  read: (from: number, to: number) => PromiseLike<Page<T>>,
): Promise<{ data: T[]; error: DirectoryError | null }> {
  const rows: T[] = []
  const size = 1000
  while (true) {
    const { data, count, error } = await read(rows.length, rows.length + size - 1)
    if (error) return { data: [], error }
    if (!data || (!data.length && count !== null && rows.length < count)) {
      return { data: [], error: { message: 'Could not load the complete directory.' } }
    }
    rows.push(...data)
    if (count === null ? data.length < size : rows.length >= count) return { data: rows, error: null }
  }
}
