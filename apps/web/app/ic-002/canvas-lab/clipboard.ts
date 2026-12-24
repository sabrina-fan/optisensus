import type { CanvasMediaImport } from './model.ts'

export type ClipboardFileDescriptor = { name: string; type: string; size: number }

export type ClipboardPayload = { text: string; files: readonly ClipboardFileDescriptor[] }

export type ClipboardClassification =
  | { kind: 'media'; items: CanvasMediaImport[]; warning: string | null }
  | { kind: 'text'; text: string; warning: string | null }
  | { kind: 'empty'; warning: string }

export type ClipboardReadItemDescriptor = { types: readonly string[] }

export type ClipboardImageType = { itemIndex: number; mimeType: string }

const INVALID_MEDIA_WARNING = '仅支持粘贴非空的图片和视频文件'
export const EMPTY_CLIPBOARD_WARNING = '剪贴板中没有可粘贴的文本、图片或视频'

export function normalizeClipboardText(raw: string): string {
  return raw.trim()
}

export function mediaKindForMime(mimeType: string): 'image' | 'video' | null {
  const normalized = mimeType.toLowerCase()
  if (normalized.startsWith('image/')) {
    return 'image'
  }
  if (normalized.startsWith('video/')) {
    return 'video'
  }
  return null
}

function toMediaImport(file: ClipboardFileDescriptor, fallbackName: string): CanvasMediaImport | null {
  const kind = mediaKindForMime(file.type)
  if (kind === null || !Number.isFinite(file.size) || file.size <= 0) {
    return null
  }
  return {
    kind,
    fileName: file.name.length > 0 ? file.name : fallbackName,
    mimeType: file.type,
    bytes: file.size,
  }
}

function fallbackMediaName(kind: 'image' | 'video'): string {
  return kind === 'image' ? 'clipboard-image.png' : 'clipboard-video.mp4'
}

function classifyMediaFiles(files: readonly ClipboardFileDescriptor[]): {
  items: CanvasMediaImport[]
  invalid: boolean
} {
  const images: CanvasMediaImport[] = []
  const videos: CanvasMediaImport[] = []
  let invalid = false
  for (const file of files) {
    const kind = mediaKindForMime(file.type)
    const item = toMediaImport(
      file,
      kind === 'video' ? fallbackMediaName('video') : fallbackMediaName('image'),
    )
    if (item === null) {
      invalid = true
    } else if (item.kind === 'image') {
      images.push(item)
    } else {
      videos.push(item)
    }
  }
  return { items: [...images, ...videos], invalid }
}

export function classifyClipboardPayload(payload: ClipboardPayload): ClipboardClassification {
  const media = classifyMediaFiles(payload.files)
  if (media.items.length > 0) {
    return { kind: 'media', items: media.items, warning: null }
  }
  const text = normalizeClipboardText(payload.text)
  const warning = payload.files.length > 0 || media.invalid ? INVALID_MEDIA_WARNING : null
  if (text.length > 0) {
    return { kind: 'text', text, warning }
  }
  return { kind: 'empty', warning: warning ?? EMPTY_CLIPBOARD_WARNING }
}

export function firstClipboardImageType(
  items: readonly ClipboardReadItemDescriptor[],
): ClipboardImageType | null {
  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex]
    if (item === undefined) {
      continue
    }
    const mimeType = item.types.find((type) => type.toLowerCase().startsWith('image/'))
    if (mimeType !== undefined) {
      return { itemIndex, mimeType }
    }
  }
  return null
}

export function firstClipboardTextItem(items: readonly ClipboardReadItemDescriptor[]): number | null {
  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex]
    if (item?.types.includes('text/plain')) {
      return itemIndex
    }
  }
  return null
}
