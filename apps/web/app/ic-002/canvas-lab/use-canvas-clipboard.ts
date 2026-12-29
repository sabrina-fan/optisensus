import { useCallback, useRef, type RefObject } from 'react'
import type { SelectionClipboard } from './editing.ts'
import type { CanvasLabDocument, CanvasLabEdge, CanvasLabNode, Point } from './model.ts'
import {
  useClipboardImport,
  type ClipboardImportOptions,
  type ClipboardStatus,
} from './use-clipboard-import.ts'
import { screenToWorld } from './viewport.ts'

const CANVAS_CLIPBOARD_MIME = 'application/x-optisensus-canvas-lab'
const FALLBACK_CENTER: Point = { x: 200, y: 200 }

type InternalClipboard = {
  token: string
  nodes: readonly CanvasLabNode[]
  edges: readonly CanvasLabEdge[]
}

type InternalCopy = { nodes: readonly CanvasLabNode[]; edges: readonly CanvasLabEdge[] }

let clipboardTokenSerial = 0

function nextClipboardToken(): string {
  clipboardTokenSerial += 1
  return `canvas-copy-${clipboardTokenSerial}`
}

function centerPoint(surface: HTMLDivElement | null, document: CanvasLabDocument): Point {
  if (surface === null) {
    return FALLBACK_CENTER
  }
  const rect = surface.getBoundingClientRect()
  return screenToWorld(document.viewport, { x: rect.width / 2, y: rect.height / 2 })
}

function matchInternalClipboard(data: DataTransfer, internal: InternalClipboard | null): InternalCopy | null {
  const token = data.getData(CANVAS_CLIPBOARD_MIME)
  if (token.length === 0 || internal === null || internal.token !== token) {
    return null
  }
  return { nodes: internal.nodes, edges: internal.edges }
}

function storeInternalCopy(event: ClipboardEvent, copied: InternalCopy): InternalClipboard | null {
  const data = event.clipboardData
  if (data === null) {
    return null
  }
  const stored = { token: nextClipboardToken(), nodes: copied.nodes, edges: copied.edges }
  data.setData(CANVAS_CLIPBOARD_MIME, stored.token)
  event.preventDefault()
  return stored
}

export type CanvasClipboardOptions = {
  surfaceRef: RefObject<HTMLDivElement | null>
  getDocument: () => CanvasLabDocument
  copySelection: () => SelectionClipboard | null
  pasteSelection: (clipboard: SelectionClipboard, center: Point) => boolean
  addText: ClipboardImportOptions['addText']
  addMedia: ClipboardImportOptions['addMedia']
}

export type CanvasClipboardController = {
  readClipboard: () => void
  cancelPendingRead: () => void
  importFile: (file: File) => void
  submitManualText: (text: string) => boolean
  status: ClipboardStatus
  isReading: boolean
  handleCopyEvent: (event: ClipboardEvent) => void
  handlePasteEvent: (event: ClipboardEvent) => void
}

export function useCanvasClipboard(options: CanvasClipboardOptions): CanvasClipboardController {
  const { surfaceRef, getDocument, copySelection, pasteSelection, addText, addMedia } = options
  const internalClipboardRef = useRef<InternalClipboard | null>(null)

  const getCenter = useCallback(
    () => centerPoint(surfaceRef.current, getDocument()),
    [getDocument, surfaceRef],
  )
  const {
    readClipboard,
    cancelPendingRead,
    importFile,
    importDataTransfer,
    submitManualText,
    status,
    isReading,
  } = useClipboardImport({ getCenter, addText, addMedia })

  const handleCopyEvent = useCallback(
    (event: ClipboardEvent) => {
      const copied = copySelection()
      if (copied !== null) {
        internalClipboardRef.current = storeInternalCopy(event, copied)
      }
    },
    [copySelection],
  )

  const handlePasteEvent = useCallback(
    (event: ClipboardEvent) => {
      const data = event.clipboardData
      if (data === null) {
        return
      }
      event.preventDefault()
      const internal = matchInternalClipboard(data, internalClipboardRef.current)
      if (internal !== null) {
        pasteSelection(internal, getCenter())
        return
      }
      importDataTransfer(data)
    },
    [getCenter, importDataTransfer, pasteSelection],
  )

  return {
    readClipboard,
    cancelPendingRead,
    importFile,
    submitManualText,
    status,
    isReading,
    handleCopyEvent,
    handlePasteEvent,
  }
}
