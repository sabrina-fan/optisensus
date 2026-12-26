'use client'

import { useCallback } from 'react'
import { importStudioPdf, type StudioBookDetail } from '../../../../../../lib/book-studio-client.ts'
import { errorText } from './book-studio-format.ts'
import { useStudioDraftForm } from './useStudioDraftForm.ts'
import { useStudioShelf } from './useBookStudioShelf.ts'

export type StudioRun = (
  label: string,
  action: () => Promise<StudioBookDetail>,
  successMessage: string,
  options?: { selectActive?: boolean },
) => Promise<void>

function useStudioRunner(canWrite: boolean, shelf: ReturnType<typeof useStudioShelf>): StudioRun {
  const { applyBook, intent, setBusy, setError, setNotice, settleShelfSelection } = shelf
  return useCallback(
    async (label, action, successMessage, options = {}) => {
      if (!canWrite) return
      const token = intent.start()
      setBusy(label)
      setError(null)
      setNotice(null)
      try {
        const detail = await action()
        if (!intent.isCurrent(token)) return
        applyBook(detail, options.selectActive ? detail.activeDraft : undefined)
        setNotice(successMessage)
      } catch (caught) {
        if (!intent.isCurrent(token)) return
        setError(errorText(caught))
        await settleShelfSelection()
      } finally {
        if (intent.isCurrent(token)) setBusy(null)
      }
    },
    [applyBook, canWrite, intent, setBusy, setError, setNotice, settleShelfSelection],
  )
}

function usePdfUpload(base: string, run: StudioRun): (file: File) => Promise<void> {
  return useCallback(
    async (file: File) => {
      await run(
        'pdf',
        async () => {
          const bytes = await file.arrayBuffer()
          return importStudioPdf(base, bytes, file.name)
        },
        `已导入《${file.name}》并提取书页。`,
      )
    },
    [base, run],
  )
}

export function useBookStudio(base: string, canWrite: boolean) {
  const shelf = useStudioShelf(base)
  const form = useStudioDraftForm(shelf.book, shelf.draftId)
  const run = useStudioRunner(canWrite, shelf)
  const uploadPdf = usePdfUpload(base, run)
  const selectDraft = (nextId: string): void => {
    shelf.setDraftId(nextId)
    shelf.setError(null)
    shelf.setNotice(null)
  }
  return { shelf, form, run, uploadPdf, selectDraft }
}
