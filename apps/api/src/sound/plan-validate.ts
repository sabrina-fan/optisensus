import { SOUND_MAX_EXTERNAL_SOUNDS } from './constants.ts'
import { SoundError } from './errors.ts'
import { derive } from './plan-build.ts'
import type { SoundPlanPayload, SoundProfile, SoundResolvedExternal, SoundTimeline } from './types.ts'
import {
  approveLicense,
  canonicalJson,
  isApprovedProfile,
  isRecord,
  isSafeInt,
  isSha256,
  validResolvedExternal,
  validTimeline,
} from './values.ts'

const CORE_KEYS = new Set([
  'formatVersion',
  'editorRevision',
  'timeline',
  'profile',
  'mutedShots',
  'externalSounds',
  'planDigest',
])
const DERIVED_KEYS = new Set(['shots', 'actions', 'cues', 'music', 'catalog'])

type SnapshotCore = {
  formatVersion: 1
  editorRevision: number
  timeline: SoundTimeline
  profile: SoundProfile
  mutedShots: number[]
  externalSounds: SoundResolvedExternal[]
}

function planInvalid(): never {
  throw new SoundError('SOUND_PLAN_INVALID', '音效方案校验失败，不能用于导出。')
}

function validSnapshotBase(value: Record<string, unknown>): boolean {
  return (
    isSafeInt(value.editorRevision) &&
    value.editorRevision >= 0 &&
    validTimeline(value.timeline) &&
    isApprovedProfile(value.profile)
  )
}

function validSnapshotLists(value: Record<string, unknown>): boolean {
  return (
    Array.isArray(value.mutedShots) &&
    value.mutedShots.every((entry) => isSafeInt(entry)) &&
    Array.isArray(value.externalSounds)
  )
}

function validSnapshotEnvelope(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value.formatVersion === 1 && validSnapshotBase(value) && validSnapshotLists(value)
}

function coreExternalSounds(raw: unknown): SoundResolvedExternal[] {
  if (!Array.isArray(raw) || raw.length > SOUND_MAX_EXTERNAL_SOUNDS) planInvalid()
  const externals: SoundResolvedExternal[] = []
  for (const entry of raw) {
    if (!validResolvedExternal(entry)) planInvalid()
    approveLicense(entry.license)
    externals.push(entry)
  }
  return externals
}

function assertCoreKeys(value: Record<string, unknown>): void {
  for (const key of Object.keys(value)) {
    if (!CORE_KEYS.has(key) && !DERIVED_KEYS.has(key)) planInvalid()
  }
}

function coreOf(value: unknown): SnapshotCore {
  if (!validSnapshotEnvelope(value)) planInvalid()
  const externalSounds = coreExternalSounds(value.externalSounds)
  assertCoreKeys(value)
  return {
    formatVersion: 1,
    editorRevision: value.editorRevision as number,
    timeline: value.timeline as SoundTimeline,
    profile: value.profile as SoundProfile,
    mutedShots: value.mutedShots as number[],
    externalSounds,
  }
}

export function validateSoundSnapshot(snapshot: unknown): {
  plan: SoundPlanPayload
  planDigest: string
} {
  const core = coreOf(snapshot)
  const source = snapshot as Record<string, unknown>
  const storedDigest = source.planDigest
  if (typeof storedDigest !== 'string' || !isSha256(storedDigest)) planInvalid()
  const derived = derive(core)
  if (derived.planDigest !== storedDigest) planInvalid()
  const stored = { ...source }
  delete stored.planDigest
  const expected = { ...derived } as Record<string, unknown>
  delete expected.planDigest
  if (canonicalJson(stored) !== canonicalJson(expected)) planInvalid()
  return { plan: derived, planDigest: derived.planDigest }
}
