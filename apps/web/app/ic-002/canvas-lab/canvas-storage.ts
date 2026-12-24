import type { CanvasLabDocument } from './model.ts'
import { CANVAS_LAB_STORAGE_KEY, serializeCanvasLabDocument } from './persistence.ts'

export function readStoredRaw(): string | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.localStorage.getItem(CANVAS_LAB_STORAGE_KEY)
  } catch {
    return null
  }
}

export function writeStoredRaw(document: CanvasLabDocument): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(CANVAS_LAB_STORAGE_KEY, serializeCanvasLabDocument(document))
  } catch {
    // 本机存储不可用时保留当前内存画布。
  }
}

export function clearStoredRaw(): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.removeItem(CANVAS_LAB_STORAGE_KEY)
  } catch {
    // 忽略本机存储不可用。
  }
}
