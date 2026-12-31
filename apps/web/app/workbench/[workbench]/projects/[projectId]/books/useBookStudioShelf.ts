'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  configureStudioBook,
  type StudioBookSettings,
  listStudioBooks,
  openStudioBook,
  type StudioBookDetail,
  type StudioBookSummary,
} from '../../../../../../lib/book-studio-client.ts'
import { errorText, mergeBookSummary, resolveStudioDraftId } from './book-studio-format.ts'
import { createShelfIntent, loadInitialShelf } from './book-shelf-hydration.ts'

function useShelfState() {
  const [books, setBooks] = useState<StudioBookSummary[]>([])
  const [book, setBook] = useState<StudioBookDetail | null>(null)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [mode, setMode] = useState<'local' | 'ai'>('local')
  const [busy, setBusy] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const booksRef = useRef<StudioBookSummary[]>([])
  const bookIdRef = useRef<string | null>(null)
  const [intent] = useState(createShelfIntent)

  const applyBook = useCallback((detail: StudioBookDetail, preferredDraftId?: string | null) => {
    const nextBooks = mergeBookSummary(booksRef.current, detail)
    booksRef.current = nextBooks
    bookIdRef.current = detail.id
    setBooks(nextBooks)
    setBook(detail)
    setDraftId((current) => resolveStudioDraftId(current, detail, preferredDraftId))
  }, [])

  return {
    books,
    setBooks,
    book,
    draftId,
    setDraftId,
    mode,
    setMode,
    busy,
    setBusy,
    loading,
    setLoading,
    error,
    notice,
    setError,
    setNotice,
    applyBook,
    intent,
    booksRef,
    bookIdRef,
  }
}

type ShelfState = ReturnType<typeof useShelfState>

function useInitialShelf(base: string, state: ShelfState) {
  const { applyBook, booksRef, bookIdRef, setBooks, setError, setLoading, intent } = state
  useEffect(() => {
    let active = true
    void loadInitialShelf({
      active: () => active,
      intent,
      books: () => booksRef.current,
      selectedId: () => bookIdRef.current,
      replaceBooks: (next) => {
        booksRef.current = next
        setBooks(next)
      },
      applyBook,
      list: async () => {
        const books = await listStudioBooks(base)
        const preferred = new URLSearchParams(window.location.search).get('bookId')
        return preferred
          ? books.toSorted((a, b) => Number(b.id === preferred) - Number(a.id === preferred))
          : books
      },
      open: (bookId) => openStudioBook(base, bookId),
    })
      .catch((caught: unknown) => {
        if (active) setError(errorText(caught))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      intent.start()
    }
  }, [applyBook, base, booksRef, bookIdRef, setBooks, setError, setLoading, intent])
}

export function useStudioShelf(base: string) {
  const state = useShelfState()
  useInitialShelf(base, state)
  const { applyBook, booksRef, bookIdRef, setBusy, setError, setNotice, intent } = state
  const loadBook = useCallback(
    async (bookId: string, label: string, fallback = false) => {
      const token = intent.start()
      setBusy(label)
      if (!fallback) {
        setError(null)
        setNotice(null)
      }
      try {
        const detail = await openStudioBook(base, bookId)
        if (intent.isCurrent(token)) {
          applyBook(detail)
          return true
        }
      } catch (caught) {
        if (intent.isCurrent(token) && !fallback) setError(errorText(caught))
      } finally {
        if (intent.isCurrent(token)) setBusy(null)
      }
      return false
    },
    [applyBook, base, intent, setBusy, setError, setNotice],
  )
  const settleShelfSelection = useCallback(async () => {
    const first = booksRef.current[0]
    if (bookIdRef.current === null && first) await loadBook(first.id, 'book', true)
  }, [booksRef, bookIdRef, loadBook])
  function configure(book: StudioBookDetail, changes: StudioBookSettings) {
    return configureStudioBook(base, book, changes)
  }
  return { ...state, loadBook, settleShelfSelection, configure }
}
