import type { PairingResolution, ScriptFormat, ScriptPairingVideoRecord } from './types.ts'

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'm4v', 'webm'] as const

const MAX_FILE_NAME = 255

type NameCheck<T> = { ok: true; value: T } | { ok: false; reason: 'invalid' | 'unsupported' }

export type ValidatedVideoName = { fileName: string; stem: string }
export type ValidatedScriptName = { fileName: string; stem: string; format: ScriptFormat }

export type PairingInputVideo = Pick<ScriptPairingVideoRecord, 'id' | 'stem' | 'choice' | 'scriptId'>

export type PairingInputScript = { id: string; stem: string }

function extensionOf(fileName: string): string | undefined {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) return undefined
  return fileName.slice(dot + 1).toLowerCase()
}

export function normalizeStem(fileName: string): string {
  const base = fileName
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\.[^.]+$/u, '')
  return base.trim()
}

function unsafeFileNameChar(code: number): boolean {
  return code <= 0x1f || code === 0x7f || code === 0x2f || code === 0x5c
}

function hasUnsafeFileNameChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (unsafeFileNameChar(value.charCodeAt(index))) return true
  }
  return false
}

function cleanFileName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_FILE_NAME) return undefined
  if (hasUnsafeFileNameChar(trimmed)) return undefined
  if (trimmed === '.' || trimmed === '..') return undefined
  return trimmed
}

export function validateVideoFileName(raw: unknown): NameCheck<ValidatedVideoName> {
  const fileName = cleanFileName(raw)
  if (fileName === undefined) return { ok: false, reason: 'invalid' }
  const extension = extensionOf(fileName)
  if (extension === undefined) return { ok: false, reason: 'invalid' }
  const stem = normalizeStem(fileName)
  if (stem.length === 0) return { ok: false, reason: 'invalid' }
  if (!(VIDEO_EXTENSIONS as readonly string[]).includes(extension)) {
    return { ok: false, reason: 'unsupported' }
  }
  return { ok: true, value: { fileName, stem } }
}

export function validateScriptFileName(raw: unknown): NameCheck<ValidatedScriptName> {
  const fileName = cleanFileName(raw)
  if (fileName === undefined) return { ok: false, reason: 'invalid' }
  const extension = extensionOf(fileName)
  if (extension === undefined) return { ok: false, reason: 'invalid' }
  const stem = normalizeStem(fileName)
  if (stem.length === 0) return { ok: false, reason: 'invalid' }
  if (extension !== 'txt' && extension !== 'md') return { ok: false, reason: 'unsupported' }
  const format: ScriptFormat = extension
  return { ok: true, value: { fileName, stem, format } }
}

function candidatesFor(
  video: PairingInputVideo,
  scripts: readonly PairingInputScript[],
): PairingInputScript[] {
  return scripts.filter((script) => script.stem === video.stem)
}

export function resolvePairing(
  video: PairingInputVideo,
  scripts: readonly PairingInputScript[],
  videos: readonly PairingInputVideo[],
): PairingResolution {
  const candidates = candidatesFor(video, scripts)
  if (video.choice === 'none') {
    return { status: 'none', scriptId: null, reason: 'manual_none', candidates }
  }
  if (video.choice === 'script') {
    const selected = scripts.find((script) => script.id === video.scriptId)
    return {
      status: 'selected',
      scriptId: selected?.id ?? null,
      reason: 'selected_script',
      candidates,
    }
  }
  return resolveAuto(video, candidates, videos)
}

function resolveAuto(
  video: PairingInputVideo,
  candidates: readonly PairingInputScript[],
  videos: readonly PairingInputVideo[],
): PairingResolution {
  if (candidates.length === 0) {
    return {
      status: 'missing',
      scriptId: null,
      reason: 'no_same_stem_script',
      candidates: [],
    }
  }
  if (candidates.length > 1) {
    return { status: 'ambiguous', scriptId: null, reason: 'multiple_scripts', candidates: [...candidates] }
  }
  const sameVideoStem = videos.filter((item) => item.stem === video.stem)
  if (sameVideoStem.length > 1) {
    return {
      status: 'ambiguous',
      scriptId: null,
      reason: 'multiple_videos',
      candidates: [...candidates],
    }
  }
  const sole = candidates[0]!
  return {
    status: 'auto_matched',
    scriptId: sole.id,
    reason: 'unique_match',
    candidates: [...candidates],
  }
}

function effectiveScriptId(
  video: PairingInputVideo,
  scripts: readonly PairingInputScript[],
  videos: readonly PairingInputVideo[],
): string | null {
  return resolvePairing(video, scripts, videos).scriptId
}

export function unmatchedScripts<T extends PairingInputScript>(
  videos: readonly PairingInputVideo[],
  scripts: readonly T[],
): T[] {
  const paired = new Set<string>()
  for (const video of videos) {
    const scriptId = effectiveScriptId(video, scripts, videos)
    if (scriptId !== null) paired.add(scriptId)
  }
  return scripts.filter((script) => !paired.has(script.id))
}
