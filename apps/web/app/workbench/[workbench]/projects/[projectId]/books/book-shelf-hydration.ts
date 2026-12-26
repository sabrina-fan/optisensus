import type { StudioBookDetail, StudioBookSummary } from '../../../../../../lib/book-studio-client.ts'

export type ShelfIntent = {
  current: () => number
  start: () => number
  isCurrent: (token: number) => boolean
}

export function createShelfIntent(): ShelfIntent {
  let epoch = 0
  return {
    current: () => epoch,
    start: () => {
      epoch += 1
      return epoch
    },
    isCurrent: (token) => token === epoch,
  }
}

function unionShelfBooks(
  current: readonly StudioBookSummary[],
  incoming: readonly StudioBookSummary[],
): StudioBookSummary[] {
  const seen = new Set(current.map((book) => book.id))
  return [...current, ...incoming.filter((book) => !seen.has(book.id))]
}

function hydrateShelf(
  current: readonly StudioBookSummary[],
  selectedId: string | null,
  serverBooks: readonly StudioBookSummary[],
): { books: StudioBookSummary[]; openBookId: string | null } {
  const books = unionShelfBooks(current, serverBooks)
  if (selectedId !== null && books.some((book) => book.id === selectedId)) {
    return { books, openBookId: null }
  }
  return { books, openBookId: books[0]?.id ?? null }
}

type InitialShelfInput = {
  active: () => boolean
  intent: ShelfIntent
  books: () => readonly StudioBookSummary[]
  selectedId: () => string | null
  replaceBooks: (books: StudioBookSummary[]) => void
  applyBook: (detail: StudioBookDetail) => void
  list: () => Promise<StudioBookSummary[]>
  open: (bookId: string) => Promise<StudioBookDetail>
}

export async function loadInitialShelf(input: InitialShelfInput): Promise<void> {
  const token = input.intent.current()
  const current = () => input.active() && input.intent.isCurrent(token)
  try {
    const listed = await input.list()
    if (!input.active()) return
    const hydration = hydrateShelf(input.books(), input.selectedId(), listed)
    input.replaceBooks(hydration.books)
    if (hydration.openBookId === null || !current()) return
    const detail = await input.open(hydration.openBookId)
    if (!current()) return
    const selected = input.selectedId()
    if (selected === null || selected === detail.id) input.applyBook(detail)
  } catch (error) {
    if (current()) throw error
  }
}
