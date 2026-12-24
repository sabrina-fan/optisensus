import { useCallback, useRef, useState } from 'react'
import {
  EMPTY_CLIPBOARD_WARNING,
  classifyClipboardPayload,
  firstClipboardImageType,
  firstClipboardTextItem,
  mediaKindForMime,
  normalizeClipboardText,
  type ClipboardClassification,
  type ClipboardFileDescriptor,
} from './clipboard.ts'
import type { CanvasMediaImport, Point } from './model.ts'

type ClipboardStatusState = 'idle' | 'ok' | 'warning' | 'error'

export type ClipboardStatus = { state: ClipboardStatusState; message: string }

type ClipboardActionResult = { ok: boolean; message: string }

export type ClipboardImportOptions = {
  getCenter: () => Point
  addText: (text: string, center: Point) => ClipboardActionResult
  addMedia: (items: readonly CanvasMediaImport[], center: Point) => ClipboardActionResult
}

export type ClipboardImport = {
  status: ClipboardStatus
  readClipboard: () => void
  importDataTransfer: (data: DataTransfer) => void
  importFile: (file: File) => void
  submitManualText: (rawText: string) => boolean
}

type ClipboardItemLike = { types: readonly string[]; getType: (type: string) => Promise<Blob> }

const INITIAL_STATUS: ClipboardStatus = {
  state: 'idle',
  message: '可粘贴文本或图片；读取被拒绝时仍可选择文件或手动输入。',
}

const UNSUPPORTED_MESSAGE = '当前浏览器不支持读取剪贴板。请选择文件或手动输入文本。'

function describeClipboardError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '剪贴板读取被拒绝（权限不足）。请选择文件或手动输入文本。'
  }
  const detail = error instanceof Error ? error.message : String(error)
  return `剪贴板读取失败（${detail}）。请选择文件或手动输入文本。`
}

function getClipboard(): Clipboard | null {
  if (typeof navigator === 'undefined') {
    return null
  }
  const clipboard = navigator.clipboard
  return typeof clipboard === 'undefined' ? null : clipboard
}

function applyResult(
  result: ClipboardActionResult,
  warning: string | null,
  setStatus: (status: ClipboardStatus) => void,
): boolean {
  const message = warning === null || warning.length === 0 ? result.message : `${result.message}；${warning}`
  setStatus({ state: result.ok ? 'ok' : 'error', message })
  return result.ok
}

function applyNormalizedText(
  rawText: string,
  warning: string | null,
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): boolean {
  const text = normalizeClipboardText(rawText)
  if (text.length === 0) {
    setStatus({ state: 'warning', message: '剪贴板中没有可粘贴的文本' })
    return false
  }
  return applyResult(options.addText(text, options.getCenter()), warning, setStatus)
}

function applyClassification(
  classification: ClipboardClassification,
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): void {
  if (classification.kind === 'media') {
    applyResult(
      options.addMedia(classification.items, options.getCenter()),
      classification.warning,
      setStatus,
    )
    return
  }
  if (classification.kind === 'text') {
    applyNormalizedText(classification.text, classification.warning, options, setStatus)
    return
  }
  setStatus({ state: 'warning', message: classification.warning })
}

function descriptorOfFile(file: File): ClipboardFileDescriptor {
  return { name: file.name, type: file.type, size: file.size }
}

function applyDataTransfer(
  data: DataTransfer,
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): void {
  const files = Array.from(data.files).map(descriptorOfFile)
  applyClassification(
    classifyClipboardPayload({ text: data.getData('text/plain'), files }),
    options,
    setStatus,
  )
}

function submitManualText(
  rawText: string,
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): boolean {
  const text = normalizeClipboardText(rawText)
  if (text.length === 0) {
    setStatus({ state: 'error', message: '请输入要添加的文本内容' })
    return false
  }
  return applyResult(options.addText(text, options.getCenter()), null, setStatus)
}

function importReadImage(
  items: readonly ClipboardItemLike[],
  image: { itemIndex: number; mimeType: string },
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): Promise<boolean> | null {
  const item = items[image.itemIndex]
  if (item === undefined) {
    return null
  }
  return item.getType(image.mimeType).then((blob) => {
    const mimeType = blob.type.length > 0 ? blob.type : image.mimeType
    const kind = mediaKindForMime(mimeType) ?? 'image'
    const fileName = kind === 'image' ? 'clipboard-image.png' : 'clipboard-video.mp4'
    applyResult(
      options.addMedia([{ kind, fileName, mimeType, bytes: blob.size }], options.getCenter()),
      null,
      setStatus,
    )
    return true
  })
}

async function importReadItems(
  itemsPromise: Promise<readonly ClipboardItemLike[]>,
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): Promise<boolean> {
  const items = await itemsPromise
  const image = firstClipboardImageType(items)
  if (image !== null) {
    const imported = importReadImage(items, image, options, setStatus)
    if (imported !== null) {
      return imported
    }
  }
  const textIndex = firstClipboardTextItem(items)
  if (textIndex === null) {
    return false
  }
  const item = items[textIndex]
  if (item === undefined) {
    return false
  }
  const blob = await item.getType('text/plain')
  const text = normalizeClipboardText(await blob.text())
  if (text.length === 0) {
    return false
  }
  applyNormalizedText(text, null, options, setStatus)
  return true
}

async function readFromClipboard(
  options: ClipboardImportOptions,
  setStatus: (status: ClipboardStatus) => void,
): Promise<void> {
  const clipboard = getClipboard()
  if (clipboard === null) {
    setStatus({ state: 'error', message: UNSUPPORTED_MESSAGE })
    return
  }
  try {
    if (typeof clipboard.read === 'function') {
      const imported = await importReadItems(clipboard.read(), options, setStatus)
      if (imported) {
        return
      }
    }
    if (typeof clipboard.readText === 'function') {
      const text = normalizeClipboardText(await clipboard.readText())
      if (text.length > 0) {
        applyNormalizedText(text, null, options, setStatus)
        return
      }
    }
    setStatus({ state: 'warning', message: EMPTY_CLIPBOARD_WARNING })
  } catch (error) {
    setStatus({ state: 'error', message: describeClipboardError(error) })
  }
}

export function useClipboardImport(options: ClipboardImportOptions): ClipboardImport {
  const optionsRef = useRef(options)
  optionsRef.current = options
  const [status, setStatus] = useState<ClipboardStatus>(INITIAL_STATUS)

  const readClipboard = useCallback(() => {
    void readFromClipboard(optionsRef.current, setStatus)
  }, [])

  const importDataTransfer = useCallback((data: DataTransfer) => {
    applyDataTransfer(data, optionsRef.current, setStatus)
  }, [])

  const importFile = useCallback((file: File) => {
    applyClassification(
      classifyClipboardPayload({ text: '', files: [descriptorOfFile(file)] }),
      optionsRef.current,
      setStatus,
    )
  }, [])

  const submitManual = useCallback((rawText: string) => {
    return submitManualText(rawText, optionsRef.current, setStatus)
  }, [])

  return { status, readClipboard, importDataTransfer, importFile, submitManualText: submitManual }
}
