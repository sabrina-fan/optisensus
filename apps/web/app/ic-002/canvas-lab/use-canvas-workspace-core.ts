import { useCallback, useRef, useState } from 'react'
import { initialCanvasLabDocument } from './document.ts'
import { emptyHistory, recordHistory, type HistoryState } from './history.ts'
import type { CanvasLabDocument, CanvasLabSnapshot } from './model.ts'

type CanvasLabStatusState = 'info' | 'ok' | 'warning' | 'error'

export type CanvasLabStatus = { state: CanvasLabStatusState; message: string }

export type CanvasActionResult = { ok: boolean; message: string }

export type CanvasWorkspaceCore = {
  document: CanvasLabDocument
  history: HistoryState<CanvasLabSnapshot>
  selection: ReadonlySet<string>
  hydrated: boolean
  status: CanvasLabStatus
  getDocument: () => CanvasLabDocument
  getSelection: () => ReadonlySet<string>
  getHistory: () => HistoryState<CanvasLabSnapshot>
  setSelection: (next: ReadonlySet<string>) => void
  replaceDocument: (next: CanvasLabDocument) => void
  replaceHistory: (next: HistoryState<CanvasLabSnapshot>) => void
  commitSnapshot: (previous: CanvasLabSnapshot, next: CanvasLabDocument) => void
  markHydrated: () => void
  publishStatus: (next: CanvasLabStatus) => void
}

export function useCanvasWorkspaceCore(): CanvasWorkspaceCore {
  const [document, setDocument] = useState<CanvasLabDocument>(() => initialCanvasLabDocument())
  const documentRef = useRef(document)
  const [history, setHistory] = useState<HistoryState<CanvasLabSnapshot>>(() => emptyHistory())
  const historyRef = useRef(history)
  const [selection, setSelectionState] = useState<ReadonlySet<string>>(() => new Set())
  const selectionRef = useRef<ReadonlySet<string>>(selection)
  const [hydrated, setHydrated] = useState(false)
  const [status, setStatus] = useState<CanvasLabStatus>({
    state: 'info',
    message: '已就绪：拖动、缩放、框选或粘贴。',
  })

  const replaceDocument = useCallback((next: CanvasLabDocument) => {
    documentRef.current = next
    setDocument(next)
  }, [])

  const setSelection = useCallback((next: ReadonlySet<string>) => {
    selectionRef.current = next
    setSelectionState(next)
  }, [])

  const commitSnapshot = useCallback((previous: CanvasLabSnapshot, next: CanvasLabDocument) => {
    const nextHistory = recordHistory(historyRef.current, previous)
    historyRef.current = nextHistory
    setHistory(nextHistory)
    documentRef.current = next
    setDocument(next)
  }, [])

  const replaceHistory = useCallback((next: HistoryState<CanvasLabSnapshot>) => {
    historyRef.current = next
    setHistory(next)
  }, [])

  const markHydrated = useCallback(() => {
    setHydrated(true)
  }, [])

  const publishStatus = useCallback((next: CanvasLabStatus) => {
    setStatus(next)
  }, [])

  const getDocument = useCallback(() => documentRef.current, [])
  const getSelection = useCallback(() => selectionRef.current, [])
  const getHistory = useCallback(() => historyRef.current, [])

  return {
    document,
    history,
    selection,
    hydrated,
    status,
    getDocument,
    getSelection,
    getHistory,
    setSelection,
    replaceDocument,
    replaceHistory,
    commitSnapshot,
    markHydrated,
    publishStatus,
  }
}
