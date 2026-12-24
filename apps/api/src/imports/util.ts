import { createHash } from 'node:crypto'
import type { MediaCategory } from './types.ts'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const IDENTIFIER_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  txt: 'text/plain',
  json: 'application/json',
  pdf: 'application/pdf',
  srt: 'text/plain',
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function locationOf(manifest: string, suffix: string): string {
  return suffix ? `${manifest}#${suffix}` : manifest
}

export function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function formatVersionLabel(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  const serialized = JSON.stringify(value)
  return serialized ?? 'unknown'
}

export function relativePathIssue(value: string): string | null {
  if (!value || value.length > 512 || hasControlChars(value)) return 'PATH_INVALID'
  if (value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/u.test(value)) return 'PATH_TRAVERSAL'
  const segments = value.split('/')
  if (segments.includes('..')) return 'PATH_TRAVERSAL'
  if (segments.some((segment) => segment === '' || segment === '.')) return 'PATH_INVALID'
  return null
}

export function joinArchivePath(prefix: string, relative: string): string {
  return `${prefix}${relative}`
}

export function basenameOf(value: string): string {
  const normalized = value.replaceAll('\\', '/')
  const parts = normalized.split('/')
  return parts[parts.length - 1] ?? ''
}

export function extensionOf(value: string): string {
  const name = basenameOf(value)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function mimeForFileName(value: string): string {
  return MIME_BY_EXTENSION[extensionOf(value)] ?? 'application/octet-stream'
}

export function categoryForMime(mimeType: string): MediaCategory {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('audio/')) return 'audio'
  if (mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'application/pdf') {
    return 'document'
  }
  return 'other'
}

export function normalizedMime(value: string): string {
  return value.split(';')[0]?.trim().toLowerCase() ?? ''
}

export function sha256Hex(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  const body = entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalJson(entryValue)}`)
  return `{${body.join(',')}}`
}

export function tryDecodeUtf8(value: Buffer): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(value)
  } catch {
    return undefined
  }
}

export function isSha256Hex(value: string): boolean {
  return SHA256_PATTERN.test(value)
}

export function isIdentifierValue(value: string): boolean {
  return IDENTIFIER_PATTERN.test(value)
}

export function isTimestampString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value))
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

export function safeAssign(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}
