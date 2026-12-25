'use client'

import { useEffect, useMemo, useState } from 'react'
import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'

export function useStudioDraftForm(book: StudioBookDetail | null, draftId: string | null) {
  const draft: StudioDraft | null = useMemo(() => {
    if (!book) return null
    return (
      book.drafts.find((entry) => entry.id === draftId) ??
      book.drafts.find((entry) => entry.id === book.activeDraft) ??
      book.drafts[0] ??
      null
    )
  }, [book, draftId])
  const [script, setScript] = useState('')
  const [category, setCategory] = useState<string>('mixed')
  const [chosenOption, setChosenOption] = useState<number | null>(null)

  useEffect(() => {
    if (!draft) {
      setScript('')
      setCategory('mixed')
      setChosenOption(null)
      return
    }
    setScript(draft.script)
    setCategory(draft.category)
    setChosenOption(draft.approved?.option ?? null)
  }, [draft?.id, draft?.revision, draft?.approved?.option])

  return { draft, script, setScript, category, setCategory, chosenOption, setChosenOption }
}
