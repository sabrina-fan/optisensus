import {
  SOUND_MAX_AUTHOR_LENGTH,
  SOUND_MAX_EXTERNAL_SOUNDS,
  SOUND_MAX_MUTED_SHOTS,
  SOUND_MAX_SOURCE_LENGTH,
  isSoundProfile,
} from './constants.ts'
import type { SoundExternalInput, SoundProfile } from './types.ts'
import { isIdentifier, isRecord, isSafeInt } from './values.ts'

const IDENTITY_FIELDS = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'project_id',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
  'createdByUserId',
  'created_by_user_id',
])

const SAVE_KEYS = ['expectedRevision', 'editorRevision', 'profile', 'mutedShots', 'externalSounds']
const EXTERNAL_KEYS = ['actionId', 'assetId', 'versionId', 'source', 'license', 'author']

export type SaveSoundInput = {
  expectedRevision: number
  editorRevision: number
  profile: SoundProfile
  mutedShots: number[]
  externalSounds: SoundExternalInput[]
}

export type SoundParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

type RecordValue = Record<string, unknown>

function invalid(): SoundParseResult<never> {
  return { ok: false, tampered: false }
}

function keyCheck(record: RecordValue, allowed: readonly string[]): SoundParseResult<true> {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) {
    return { ok: false, tampered: extra.some((key) => IDENTITY_FIELDS.has(key)) }
  }
  return { ok: true, value: true }
}

function externalText(value: RecordValue): SoundParseResult<{ source: string; license: string }> {
  if (typeof value.source !== 'string' || typeof value.license !== 'string') return invalid()
  const source = value.source.trim()
  const license = value.license.trim()
  if (
    source.length === 0 ||
    source.length > SOUND_MAX_SOURCE_LENGTH ||
    license.length === 0 ||
    license.length > 64
  ) {
    return invalid()
  }
  return { ok: true, value: { source, license } }
}

function parseExternal(value: unknown): SoundParseResult<SoundExternalInput> {
  if (!isRecord(value)) return invalid()
  const keys = keyCheck(value, EXTERNAL_KEYS)
  if (!keys.ok) return keys
  const { actionId, assetId, versionId } = value
  if (!isIdentifier(actionId) || !isIdentifier(assetId) || !isIdentifier(versionId)) {
    return invalid()
  }
  const text = externalText(value)
  if (!text.ok) return text
  return parseExternalAuthor(value, {
    actionId,
    assetId,
    versionId,
    source: text.value.source,
    license: text.value.license,
  })
}

function parseExternalAuthor(
  value: RecordValue,
  base: SoundExternalInput,
): SoundParseResult<SoundExternalInput> {
  if (value.author === undefined) return { ok: true, value: base }
  if (typeof value.author !== 'string') return invalid()
  const author = value.author.trim()
  if (author.length > SOUND_MAX_AUTHOR_LENGTH) return invalid()
  return { ok: true, value: { ...base, author } }
}

function parseExternalList(value: unknown): SoundParseResult<SoundExternalInput[]> {
  if (value === undefined) return { ok: true, value: [] }
  if (!Array.isArray(value) || value.length > SOUND_MAX_EXTERNAL_SOUNDS) return invalid()
  const result: SoundExternalInput[] = []
  for (const entry of value) {
    const parsed = parseExternal(entry)
    if (!parsed.ok) return parsed
    result.push(parsed.value)
  }
  return { ok: true, value: result }
}

function parseMutedShots(value: unknown): SoundParseResult<number[]> {
  if (value === undefined) return { ok: true, value: [] }
  if (!Array.isArray(value) || value.length > SOUND_MAX_MUTED_SHOTS) return invalid()
  const seen = new Set<number>()
  const shots: number[] = []
  for (const entry of value) {
    if (!isSafeInt(entry) || entry < 0 || entry > 10_000 || seen.has(entry)) return invalid()
    seen.add(entry)
    shots.push(entry)
  }
  return { ok: true, value: shots }
}

export function parseSaveSoundBody(body: unknown): SoundParseResult<SaveSoundInput> {
  if (!isRecord(body)) return invalid()
  const keys = keyCheck(body, SAVE_KEYS)
  if (!keys.ok) return keys
  const { expectedRevision, editorRevision, profile } = body
  if (!isSafeInt(expectedRevision) || expectedRevision < 0) return invalid()
  if (!isSafeInt(editorRevision) || editorRevision < 0) return invalid()
  if (!isSoundProfile(profile)) return invalid()
  const mutedShots = parseMutedShots(body.mutedShots)
  if (!mutedShots.ok) return mutedShots
  const externalSounds = parseExternalList(body.externalSounds)
  if (!externalSounds.ok) return externalSounds
  return {
    ok: true,
    value: {
      expectedRevision,
      editorRevision,
      profile,
      mutedShots: mutedShots.value,
      externalSounds: externalSounds.value,
    },
  }
}

export function parseEmptySoundBody(body: unknown): boolean {
  if (body === undefined || body === null) return true
  return isRecord(body) && Object.keys(body).length === 0
}
