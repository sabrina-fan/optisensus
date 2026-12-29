'use client'

import { useCallback, useEffect, useRef } from 'react'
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

type StudioRunRequest = {
  token: number
  intentToken: number
  action: () => Promise<StudioBookDetail>
  successMessage: string
  options: { selectActive?: boolean }
}

type StudioRunExecutionContext = Pick<
  ReturnType<typeof useStudioShelf>,
  'applyBook' | 'intent' | 'setBusy' | 'setError' | 'setNotice' | 'settleShelfSelection'
> & {
  base: string
  mounted: { current: boolean }
  identityRef: { current: string }
  inFlight: { current: { identity: string; token: number } | null }
}

function isStudioRunCurrent(context: StudioRunExecutionContext, request: StudioRunRequest): boolean {
  return (
    context.mounted.current &&
    context.identityRef.current === context.base &&
    context.inFlight.current?.token === request.token &&
    context.intent.isCurrent(request.intentToken)
  )
}

function releaseStudioRun(context: StudioRunExecutionContext, request: StudioRunRequest): void {
  if (context.inFlight.current?.token === request.token) context.inFlight.current = null
  const intentCurrent = context.intent.isCurrent(request.intentToken)
  if (context.mounted.current && context.identityRef.current === context.base && intentCurrent) {
    context.setBusy(null)
  }
}

async function executeStudioRun(
  context: StudioRunExecutionContext,
  request: StudioRunRequest,
): Promise<void> {
  try {
    const detail = await request.action()
    if (!isStudioRunCurrent(context, request)) return
    context.applyBook(detail, request.options.selectActive ? detail.activeDraft : undefined)
    context.setNotice(request.successMessage)
  } catch (caught) {
    if (!isStudioRunCurrent(context, request)) return
    context.setError(errorText(caught))
    await context.settleShelfSelection()
  } finally {
    releaseStudioRun(context, request)
  }
}

function useStudioRunner(
  base: string,
  canWrite: boolean,
  shelf: ReturnType<typeof useStudioShelf>,
): StudioRun {
  const { applyBook, intent, setBusy, setError, setNotice, settleShelfSelection } = shelf
  const identityRef = useRef(base)
  identityRef.current = base
  const mounted = useRef(true)
  const sequence = useRef(0)
  const inFlight = useRef<{ identity: string; token: number } | null>(null)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      inFlight.current = null
    }
  }, [])
  useEffect(() => {
    inFlight.current = null
    setBusy(null)
  }, [base, setBusy])
  return useCallback(
    async (label, action, successMessage, options = {}) => {
      if (!canWrite || !mounted.current || inFlight.current?.identity === base) return
      const token = (sequence.current += 1)
      inFlight.current = { identity: base, token }
      const request: StudioRunRequest = {
        token,
        intentToken: intent.start(),
        action,
        successMessage,
        options,
      }
      setBusy(label)
      setError(null)
      setNotice(null)
      await executeStudioRun(
        {
          base,
          mounted,
          identityRef,
          inFlight,
          applyBook,
          intent,
          setBusy,
          setError,
          setNotice,
          settleShelfSelection,
        },
        request,
      )
    },
    [applyBook, base, canWrite, intent, setBusy, setError, setNotice, settleShelfSelection],
  )
}

function usePdfUpload(base: string, run: StudioRun): (file: File) => Promise<void> {
  return useCallback(
    async (file: File) => {
      await run(
        'pdf',
        async () => importStudioPdf(base, file, file.name),
        `已导入《${file.name}》并提取书页。`,
      )
    },
    [base, run],
  )
}

export function useBookStudio(base: string, canWrite: boolean) {
  const shelf = useStudioShelf(base)
  const form = useStudioDraftForm(shelf.book, shelf.draftId)
  const run = useStudioRunner(base, canWrite, shelf)
  const uploadPdf = usePdfUpload(base, run)
  const selectDraft = (nextId: string): void => {
    shelf.setDraftId(nextId)
    shelf.setError(null)
    shelf.setNotice(null)
  }
  return { shelf, form, run, uploadPdf, selectDraft }
}
