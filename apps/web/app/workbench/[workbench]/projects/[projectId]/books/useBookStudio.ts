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

type RunnerHost = {
  applyBook: (detail: StudioBookDetail, preferredDraftId?: string | null) => void
  setBusy: (value: string | null) => void
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
}

function useStudioRunner(
  canWrite: boolean,
  applyBook: RunnerHost['applyBook'],
  setBusy: RunnerHost['setBusy'],
  setError: RunnerHost['setError'],
  setNotice: RunnerHost['setNotice'],
): StudioRun {
  return useCallback(
    async (label, action, successMessage, options = {}) => {
      if (!canWrite) return
      setBusy(label)
      setError(null)
      setNotice(null)
      try {
        const detail = await action()
        applyBook(detail, options.selectActive ? detail.activeDraft : undefined)
        setNotice(successMessage)
      } catch (caught) {
        setError(errorText(caught))
      } finally {
        setBusy(null)
      }
    },
    [applyBook, canWrite, setBusy, setError, setNotice],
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
  const run = useStudioRunner(canWrite, shelf.applyBook, shelf.setBusy, shelf.setError, shelf.setNotice)
  const uploadPdf = usePdfUpload(base, run)
  const selectDraft = (nextId: string): void => {
    shelf.setDraftId(nextId)
    shelf.setError(null)
    shelf.setNotice(null)
  }
  return { shelf, form, run, uploadPdf, selectDraft }
}
