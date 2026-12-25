'use client'

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import {
  listStudioBooks,
  openStudioBook,
  type StudioBookDetail,
  type StudioBookSummary,
} from '../../../../../../lib/book-studio-client.ts'
import { errorText, mergeBookSummary, resolveStudioDraftId } from './book-studio-format.ts'

function useInitialStudioLoad(
  base: string,
  applyBook: (detail: StudioBookDetail, preferredDraftId?: string | null) => void,
  setBooks: Dispatch<SetStateAction<StudioBookSummary[]>>,
  setError: Dispatch<SetStateAction<string | null>>,
  setLoading: Dispatch<SetStateAction<boolean>>,
): void {
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const listed = await listStudioBooks(base)
        if (!active) return
        setBooks(listed)
        const first = listed[0]
        if (first) {
          const detail = await openStudioBook(base, first.id)
          if (!active) return
          applyBook(detail)
        }
      } catch (caught) {
        if (active) setError(errorText(caught))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [applyBook, base, setBooks, setError, setLoading])
}

export function useStudioShelf(base: string) {
  const [books, setBooks] = useState<StudioBookSummary[]>([])
  const [book, setBook] = useState<StudioBookDetail | null>(null)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [mode, setMode] = useState<'local' | 'ai'>('local')
  const [busy, setBusy] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const applyBook = useCallback((detail: StudioBookDetail, preferredDraftId?: string | null) => {
    setBook(detail)
    setBooks((current) => mergeBookSummary(current, detail))
    setDraftId((current) => resolveStudioDraftId(current, detail, preferredDraftId))
  }, [])

  const loadBook = useCallback(
    async (bookId: string, label: string) => {
      setBusy(label)
      setError(null)
      setNotice(null)
      try {
        const detail = await openStudioBook(base, bookId)
        applyBook(detail)
      } catch (caught) {
        setError(errorText(caught))
      } finally {
        setBusy(null)
      }
    },
    [applyBook, base],
  )

  useInitialStudioLoad(base, applyBook, setBooks, setError, setLoading)

  return {
    books,
    book,
    draftId,
    setDraftId,
    mode,
    setMode,
    busy,
    setBusy,
    loading,
    error,
    notice,
    setError,
    setNotice,
    applyBook,
    loadBook,
  }
}
