import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { initialCanvasLabDocument } from './document.ts'
import { emptyHistory, recordHistory, type HistoryState } from './history.ts'
import type { CanvasLabDocument, CanvasLabSnapshot } from './model.ts'

type CanvasLabStatusState = 'info' | 'ok' | 'warning' | 'error'

export type CanvasLabStatus = { state: CanvasLabStatusState; message: string }

export type CanvasActionResult = { ok: boolean; message: string }

export type CanvasWorkspaceCore = {
  document: CanvasLabDocument
  documentRef: RefObject<CanvasLabDocument>
  history: HistoryState<CanvasLabSnapshot>
  setHistory: Dispatch<SetStateAction<HistoryState<CanvasLabSnapshot>>>
  historyRef: RefObject<HistoryState<CanvasLabSnapshot>>
  selection: ReadonlySet<string>
  selectionRef: RefObject<ReadonlySet<string>>
  hydrated: boolean
  setHydrated: Dispatch<SetStateAction<boolean>>
  status: CanvasLabStatus
  setStatus: Dispatch<SetStateAction<CanvasLabStatus>>
  getDocument: () => CanvasLabDocument
  getSelection: () => ReadonlySet<string>
  setSelection: (next: ReadonlySet<string>) => void
  replaceDocument: (next: CanvasLabDocument) => void
  commitSnapshot: (previous: CanvasLabSnapshot, next: CanvasLabDocument) => void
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

  const getDocument = useCallback(() => documentRef.current, [])
  const getSelection = useCallback(() => selectionRef.current, [])

  return {
    document,
    documentRef,
    history,
    setHistory,
    historyRef,
    selection,
    selectionRef,
    hydrated,
    setHydrated,
    status,
    setStatus,
    getDocument,
    getSelection,
    setSelection,
    replaceDocument,
    commitSnapshot,
  }
}
