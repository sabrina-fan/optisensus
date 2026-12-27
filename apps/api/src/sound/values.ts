import { createHash } from 'node:crypto'
import {
  SOUND_BASE_GAIN,
  SOUND_DUCK_GAIN,
  SOUND_MUSIC_SPEC,
  SOUND_PROFILES,
  SOUND_TARGET_RMS_DB,
  isApprovedLicense,
} from './constants.ts'
import { SoundError } from './errors.ts'
import type {
  SoundMusicPlan,
  SoundMusicSpec,
  SoundPlanPayload,
  SoundProfile,
  SoundResolvedExternal,
  SoundTimeline,
} from './types.ts'

const SUPPORTED_AUDIO_TYPES = [
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
]

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`
}

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function digestOfPlan(plan: Omit<SoundPlanPayload, 'planDigest'>): string {
  return sha256Hex(canonicalJson(plan))
}

export function normalizedContentType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
}

export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

export function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function isPositiveInt(value: unknown): value is number {
  return isSafeInt(value) && value > 0
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isSupportedAudioType(value: string): boolean {
  return SUPPORTED_AUDIO_TYPES.includes(normalizedContentType(value))
}

export function approveLicense(
  value: unknown,
  invalidCode: 'SOUND_ASSET_INVALID' | 'SOUND_LICENSE_REJECTED' = 'SOUND_LICENSE_REJECTED',
): string {
  const candidate = typeof value === 'string' ? value.trim() : ''
  if (!isApprovedLicense(candidate)) {
    throw new SoundError('SOUND_LICENSE_REJECTED', '音效素材未获授权，不能进入成片。')
  }
  if (invalidCode !== 'SOUND_LICENSE_REJECTED') {
    throw new SoundError(invalidCode, '外部音效授权无效。')
  }
  return candidate
}

function nonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function finiteInRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function validTimelineIdentity(value: Record<string, unknown>): boolean {
  return (
    isIdentifier(value.assetId) &&
    isIdentifier(value.versionId) &&
    nonEmptyText(value.name) &&
    nonEmptyText(value.fileName)
  )
}

function validTimelineAsset(value: Record<string, unknown>): boolean {
  return (
    isSha256(value.sha256) &&
    isPositiveInt(value.byteSize) &&
    isPositiveInt(value.width) &&
    isPositiveInt(value.height)
  )
}

function validTimelineMotion(value: Record<string, unknown>): boolean {
  return (
    finiteInRange(value.fps, 1, 240) &&
    isPositiveInt(value.frameCount) &&
    finiteInRange(value.durationSeconds, Number.MIN_VALUE, Number.MAX_VALUE)
  )
}

function validShotEnds(ends: unknown, frames: unknown): ends is number[] {
  return (
    Array.isArray(ends) &&
    ends.length > 0 &&
    ends.at(-1) === frames &&
    ends.every((end, i) => Number.isSafeInteger(end) && end > (i === 0 ? 0 : ends[i - 1]))
  )
}

export function validTimeline(value: unknown): value is SoundTimeline {
  if (!isRecord(value)) return false
  if (value.bookShotEnds !== undefined && !validShotEnds(value.bookShotEnds, value.frameCount)) return false
  return validTimelineIdentity(value) && validTimelineAsset(value) && validTimelineMotion(value)
}

function validExternalIdentity(value: Record<string, unknown>): boolean {
  return isIdentifier(value.actionId) && isIdentifier(value.assetId) && isIdentifier(value.versionId)
}

function validExternalAudio(value: Record<string, unknown>): boolean {
  return (
    typeof value.contentType === 'string' &&
    isSupportedAudioType(value.contentType) &&
    isSha256(value.sha256) &&
    isPositiveInt(value.byteSize)
  )
}

function validExternalRights(value: Record<string, unknown>): boolean {
  return (
    typeof value.source === 'string' &&
    value.source.trim().length > 0 &&
    typeof value.license === 'string' &&
    typeof value.author === 'string'
  )
}

export function validResolvedExternal(value: unknown): value is SoundResolvedExternal {
  if (!isRecord(value)) return false
  if (!nonEmptyText(value.fileName)) return false
  return validExternalIdentity(value) && validExternalAudio(value) && validExternalRights(value)
}

export function isApprovedProfile(value: unknown): value is SoundProfile {
  return typeof value === 'string' && (SOUND_PROFILES as readonly string[]).includes(value)
}

export function musicPlanFor(
  timeline: SoundTimeline,
  spec: SoundMusicSpec = SOUND_MUSIC_SPEC,
): SoundMusicPlan {
  const samples = Math.round((timeline.frameCount * spec.sampleRate) / timeline.fps)
  const durationSeconds = round6(timeline.frameCount / timeline.fps)
  const barSeconds = (spec.beatsPerBar * 60) / spec.bpm
  return {
    spec,
    frames: timeline.frameCount,
    fps: timeline.fps,
    sampleRate: spec.sampleRate,
    samples,
    durationSeconds,
    bars: Math.max(1, Math.ceil(durationSeconds / barSeconds)),
    baseGain: SOUND_BASE_GAIN,
    duckGain: SOUND_DUCK_GAIN,
    targetRmsDb: SOUND_TARGET_RMS_DB,
  }
}
