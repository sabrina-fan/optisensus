import { createInitialDocument } from './document.ts'
import type { LabDocument } from './model.ts'
import { STORAGE_KEY, STORAGE_VERSION } from './model.ts'
import { parseLabDocument } from './validation.ts'

export type StoredLabState = {
  storageVersion: 1
  document: LabDocument
}

export type LoadedLabState = {
  document: LabDocument
  restored: boolean
  warning?: string
}

export function serializeLabState(document: LabDocument): string {
  const state: StoredLabState = { storageVersion: STORAGE_VERSION, document }
  return JSON.stringify(state)
}

export function parseStoredLabState(value: unknown): StoredLabState | null {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const record = value as Record<string, unknown>
    if (record.storageVersion !== STORAGE_VERSION) return null
    const document = parseLabDocument(record.document)
    return { storageVersion: 1, document }
  } catch {
    return null
  }
}

function defaultState(warning?: string): LoadedLabState {
  return warning === undefined
    ? { document: createInitialDocument(), restored: false }
    : { document: createInitialDocument(), restored: false, warning }
}

export function loadLabState(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  scope = STORAGE_KEY,
): LoadedLabState {
  if (!storage) return defaultState()
  let raw: string | null
  try {
    raw = storage.getItem(scope)
  } catch {
    return defaultState('无法读取本地存储，已载入空白样例')
  }
  if (raw === null) return defaultState()
  try {
    const parsed = parseStoredLabState(JSON.parse(raw))
    if (!parsed) return defaultState('已保存的导演台工程无效，已载入空白样例')
    return { document: parsed.document, restored: true }
  } catch {
    return defaultState('已保存的导演台工程损坏，已载入空白样例')
  }
}

export function saveLabState(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  document: LabDocument,
  scope = STORAGE_KEY,
): { ok: boolean; error?: string } {
  if (!storage) return { ok: false, error: '本地存储不可用' }
  try {
    storage.setItem(scope, serializeLabState(document))
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '写入本地存储失败' }
  }
}
