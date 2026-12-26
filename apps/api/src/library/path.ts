import { LibraryError } from './errors.ts'
import { LIBRARY_KINDS, MAX_RELATIVE_PATH, type LibraryKind } from './categories.ts'

export type NormalizedPath =
  | { ok: true; path: string; fileName: string }
  | { ok: false; reason: 'hidden' | 'invalid' }

const HIDDEN_PREFIXES = ['.', '~', '$']
const BLOCKED_SEGMENTS = new Set(['system volume information', '__pycache__', 'node_modules'])
const DRIVE_PREFIX = /^[A-Za-z]:/u

function segmentReason(segment: string): 'hidden' | 'invalid' | undefined {
  if (segment.length === 0 || segment === '.' || segment === '..') return 'invalid'
  if (HIDDEN_PREFIXES.some((prefix) => segment.startsWith(prefix))) return 'hidden'
  if (segment.length > 255 || BLOCKED_SEGMENTS.has(segment.toLowerCase())) return 'invalid'
  return undefined
}

export function normalizeRelativePath(raw: string): NormalizedPath {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, reason: 'invalid' }
  const unified = raw.replaceAll('\\', '/')
  if (unified.startsWith('/') || DRIVE_PREFIX.test(unified)) return { ok: false, reason: 'invalid' }
  const segments = unified.split('/')
  for (const segment of segments) {
    const reason = segmentReason(segment)
    if (reason) return { ok: false, reason }
  }
  const path = segments.join('/')
  if (path.length > MAX_RELATIVE_PATH) return { ok: false, reason: 'invalid' }
  return { ok: true, path, fileName: segments.at(-1)! }
}

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf('.')
  return index < 0 ? '' : fileName.slice(index).toLowerCase()
}

export function mediaTypeOf(fileName: string): { kind: LibraryKind; contentType: string } | undefined {
  const extension = extensionOf(fileName)
  if (!Object.hasOwn(LIBRARY_KINDS, extension)) return undefined
  return LIBRARY_KINDS[extension as keyof typeof LIBRARY_KINDS]
}

export function fileStem(fileName: string): string {
  const index = fileName.lastIndexOf('.')
  return index <= 0 ? fileName : fileName.slice(0, index)
}

export function libraryPathKey(path: string): string {
  return path.normalize('NFC').toLowerCase()
}

export function matchPathGroup<T extends { relativePath: string }>(
  group: readonly T[],
  path: string,
): T | undefined {
  if (group.length <= 1) return group[0]
  const exact = group.find((item) => item.relativePath === path)
  if (!exact) throw new LibraryError('LIBRARY_ITEM_CONFLICT', '存在多个同名素材，请使用原路径。')
  return exact
}
