import { basename } from 'node:path'
import { type JmJsonObject, type JmPurpose, type JmShootingMode, type JmTaskRecord } from '../jm/types.ts'
import { type AdapterContext, type AdapterMapping } from './adapter-types.ts'
import { referenceDigest } from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import { type CatalogFile } from './catalog-types.ts'
import { jmTaskId, jmTaskScope } from './jm-ids.ts'
import {
  dateOr,
  deterministicId,
  digestJson,
  finitePositive,
  isRecord,
  recordArray,
  safeFieldPath,
  sanitizeValue,
  sha256,
  text,
} from './util.ts'

export type JsonObject = Record<string, unknown>

export type TaskSnapshot = {
  file: CatalogFile
  data: JsonObject
  sourceTaskId: string
  roundNumber: number
  roundKey: string
  status: string
  updated: string
}

export function jsonObject(bytes: Buffer): JsonObject | null {
  try {
    const parsed = JSON.parse(bytes.toString('utf8')) as unknown
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function timestampOf(value: unknown): string {
  if (typeof value === 'string' && !Number.isNaN(new Date(value).getTime())) return value
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString()
  return '1970-01-01T00:00:00.000Z'
}

export async function taskSnapshots(files: readonly CatalogFile[]): Promise<TaskSnapshot[]> {
  const snapshots: TaskSnapshot[] = []
  for (const file of files) {
    if (file.name !== 'task.json') continue
    const data = jsonObject(await readVerifiedSourceFile(file))
    if (data === null) continue
    const sourceTaskId = text(data.id, `snapshot-${file.digest.slice(0, 16)}`)
    const roundNumber = finitePositive(data.round_number, 1)
    snapshots.push({
      file,
      data,
      sourceTaskId,
      roundNumber,
      roundKey: text(data.round_key, `legacy-round-${roundNumber}`),
      status: text(data.status, 'draft'),
      updated: timestampOf(data.updated ?? data.created),
    })
  }
  return snapshots
}

function snapshotRank(snapshot: TaskSnapshot): string {
  const completed = snapshot.status === 'complete' || snapshot.status === 'completed' ? '1' : '0'
  return `${completed}:${snapshot.updated}:${snapshot.file.digest}`
}

export function primarySnapshot(snapshots: readonly TaskSnapshot[]): TaskSnapshot | null {
  return (
    [...snapshots].sort((left, right) => snapshotRank(right).localeCompare(snapshotRank(left)))[0] ?? null
  )
}

export function sanitizedRecord(value: unknown, path: string, unmapped: string[]): JsonObject {
  const sanitized = sanitizeValue(value)
  unmapped.push(...sanitized.excludedFields.map((field) => `${path}.${field}`))
  if (!isRecord(sanitized.value)) return {}
  const result: JsonObject = { ...sanitized.value }
  for (const key of ['budget', 'spent', 'cost']) {
    if (key in result) {
      delete result[key]
      unmapped.push(`${path}.${key}`)
    }
  }
  return result
}

const TIMING_KEYS = new Set(['source', 'total_seconds', 'segments', 'speech_rate'])
const PACE_PROFILE_KEYS = new Set([
  'speed',
  'sample_seconds',
  'spoken_characters',
  'source',
  'note',
  'analysis_id',
  'profile_key',
])

function discloseUnknown(data: JsonObject, known: ReadonlySet<string>, path: string, unmapped: string[]) {
  for (const key of Object.keys(data)) {
    if (!known.has(key)) unmapped.push(`${path}.${safeFieldPath(key)}`)
  }
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizedTiming(value: unknown, unmapped: string[]): JmTaskRecord['timing'] {
  if (value === null || value === undefined) return null
  const raw = sanitizedRecord(value, 'timing', unmapped)
  if (
    typeof raw.source !== 'string' ||
    !finiteNumber(raw.total_seconds) ||
    !finiteNumber(raw.segments) ||
    !finiteNumber(raw.speech_rate)
  ) {
    unmapped.push('timing')
    return null
  }
  discloseUnknown(raw, TIMING_KEYS, 'timing', unmapped)
  return {
    source: raw.source,
    total_seconds: raw.total_seconds,
    segments: raw.segments,
    speech_rate: raw.speech_rate,
  }
}

function normalizedPaceProfile(value: unknown, unmapped: string[]): JmTaskRecord['paceProfile'] {
  if (value === null || value === undefined) return null
  const raw = sanitizedRecord(value, 'pace_profile', unmapped)
  if (
    !finiteNumber(raw.speed) ||
    !finiteNumber(raw.sample_seconds) ||
    !finiteNumber(raw.spoken_characters) ||
    typeof raw.source !== 'string' ||
    typeof raw.note !== 'string' ||
    typeof raw.analysis_id !== 'string' ||
    typeof raw.profile_key !== 'string'
  ) {
    unmapped.push('pace_profile')
    return null
  }
  discloseUnknown(raw, PACE_PROFILE_KEYS, 'pace_profile', unmapped)
  return {
    speed: raw.speed,
    sample_seconds: raw.sample_seconds,
    spoken_characters: raw.spoken_characters,
    source: raw.source,
    note: raw.note,
    analysis_id: raw.analysis_id,
    profile_key: raw.profile_key,
  }
}

function expectedSecondsOf(value: unknown, unmapped: string[]): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 6000) return value
  unmapped.push('expected_seconds')
  return null
}

function sanitizedSegments(snapshot: TaskSnapshot, unmapped: string[]): JmJsonObject[] {
  return recordArray(snapshot.data.segments).map(
    (segment, index) => sanitizedRecord(segment, `segments[${index}]`, unmapped) as unknown as JmJsonObject,
  )
}

function purposeOf(value: unknown): JmPurpose {
  return value === 'tour' ? 'tour' : 'narration'
}

function shootingModeOf(value: unknown): JmShootingMode {
  return value === 'selfie' ? 'selfie' : 'tripod'
}

function durationSourceOf(value: unknown): 'auto' | 'text' | 'benchmark' {
  return value === 'text' || value === 'benchmark' ? value : 'auto'
}

const mappedKeys = new Set([
  'id',
  'name',
  'production_mode',
  'script',
  'scene',
  'speed',
  'segments',
  'duration_source',
  'expected_seconds',
  'timing',
  'pace_profile',
  'shooting_mode',
  'wardrobe',
  'created',
  'updated',
  'round_number',
  'round_key',
  'status',
  'library_id',
  'output',
  'finished_file',
])
export function taskInput(context: AdapterContext, snapshot: TaskSnapshot, unmapped: string[]) {
  const data = snapshot.data
  const timing = normalizedTiming(data.timing, unmapped)
  const paceProfile = normalizedPaceProfile(data.pace_profile, unmapped)
  discloseUnknown(data, mappedKeys, 'task', unmapped)
  for (const key of ['budget', 'spent']) {
    if (key in data) unmapped.push(`task.${key}`)
  }
  return {
    id: jmTaskId(snapshot.sourceTaskId),
    scope: jmTaskScope(context, snapshot.sourceTaskId),
    name: text(data.name, snapshot.sourceTaskId),
    kind: purposeOf(data.production_mode),
    script: text(data.script, ''),
    scene: text(data.scene, ''),
    speed: finitePositive(data.speed, 1),
    budget: 0,
    spent: 0,
    segments: sanitizedSegments(snapshot, unmapped),
    durationSource: durationSourceOf(data.duration_source),
    expectedSeconds: expectedSecondsOf(data.expected_seconds, unmapped),
    timing,
    paceProfile,
    paceAnalysis: null,
    tourSettings: null,
    shootingMode: shootingModeOf(data.shooting_mode),
    wardrobe: text(data.wardrobe, ''),
    tailFrameState: null,
    generationState: null,
    promptHistory: [],
    budgetRequests: [],
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    createdByUserId: context.scope.userId,
    now: dateOr(data.created, context.now),
  }
}

export function resolveUnitFile(files: readonly CatalogFile[], reference: string): CatalogFile | null {
  const name = basename(reference.replaceAll('\\', '/'))
  return files.find((file) => file.name === name) ?? null
}

function resolveTaskReference(
  unitFiles: readonly CatalogFile[],
  sourceFiles: readonly CatalogFile[],
  reference: string,
): CatalogFile | null {
  const local = resolveUnitFile(unitFiles, reference)
  if (local !== null) return local
  const name = basename(reference.replaceAll('\\', '/'))
  const matches = sourceFiles.filter((file) => file.name === name)
  return matches.length === 1 ? matches[0]! : null
}

type References = { output: number; finished_file: number; missing: string[] }
function indexReferences(context: AdapterContext, data: JsonObject, counts: References) {
  const references: string[] = []
  for (const key of ['output', 'finished_file'] as const) {
    const value = data[key]
    if (typeof value !== 'string' || value.length === 0) continue

    counts[key]++
    const digest = referenceDigest(value)
    references.push(digest)
    if (resolveTaskReference(context.unit.files, context.sourceFiles, value) === null)
      counts.missing.push(digest)
  }
  return references
}

async function indexTaskSnapshot(
  context: AdapterContext,
  snapshot: TaskSnapshot,
  counts: References,
): Promise<AdapterMapping> {
  const candidate = {
    sourceTaskIdHash: sha256(snapshot.sourceTaskId).slice(0, 24),
    sourceDigest: snapshot.file.digest,
    roundNumber: snapshot.roundNumber,
    roundKeyHash: sha256(snapshot.roundKey).slice(0, 24),
    status: snapshot.status,
    segmentCount: recordArray(snapshot.data.segments).length,
    outputReferenceDigests: indexReferences(context, snapshot.data, counts),
    budgetExcluded: true,
  }
  const candidateBytes = Buffer.from(JSON.stringify(candidate))
  await context.artifacts.put('sanitized', candidateBytes, false)
  const candidateId = deterministicId('jms', digestJson(candidate), 24)
  return {
    sourceKey: snapshot.file.sourceKey,
    targetKind: 'jm_task_snapshot',
    targetId: candidateId,
    status: 'candidate',
    reasonCodes: ['TASK_SNAPSHOT_PRESERVED', 'FINISHED_AND_OUTPUT_INDEXED'],
  }
}

export async function indexSnapshots(
  context: AdapterContext,
  snapshots: readonly TaskSnapshot[],
  unmapped: string[],
) {
  const counts: References = { output: 0, finished_file: 0, missing: [] }
  const mappings: AdapterMapping[] = []
  for (const snapshot of snapshots) {
    mappings.push(await indexTaskSnapshot(context, snapshot, counts))
  }
  let archiveSegments = 0
  const archiveFiles = context.unit.files.filter((file) => file.name === 'archive.json')
  for (const file of archiveFiles) {
    const data = jsonObject(await readVerifiedSourceFile(file))
    if (data === null) {
      unmapped.push('archive_json_unparseable')
      continue
    }
    const segments = recordArray(data.segments).length
    archiveSegments += segments
    const candidate = {
      schema: 'original-migration.jm-archive-snapshot@1',
      sourceDigest: file.digest,
      status: text(data.status, 'unknown'),
      segmentCount: segments,
      outputReferenceDigests: indexReferences(context, data, counts),
      budgetExcluded: true,
    }
    await context.artifacts.put('sanitized', Buffer.from(JSON.stringify(candidate)), false)
    mappings.push({
      sourceKey: file.sourceKey,
      targetKind: 'jm_archive_snapshot',
      targetId: deterministicId('jma', digestJson(candidate), 24),
      status: 'candidate',
      reasonCodes: ['ARCHIVE_SNAPSHOT_PRESERVED', 'HISTORICAL_BUDGET_NOT_WRITTEN'],
    })
  }

  return {
    mappings,
    missing: counts.missing,
    archiveSegments,
    archives: archiveFiles.length,
    outputReferences: counts.output,
    finishedFileReferences: counts.finished_file,
  }
}

export function taskOutcomes(context: AdapterContext, primary: TaskSnapshot, taskId: string) {
  return context.unit.files.map((file) => {
    if (file.sourceKey === primary.file.sourceKey) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['JM_TASK_MAPPED'],
        targetKind: 'jm_task',
        targetId: taskId,
      }
    }
    if (file.name === 'task.json') {
      return {
        sourceKey: file.sourceKey,
        disposition: 'raw_preserved' as const,
        reasonCodes: ['MULTIPLE_TASK_SNAPSHOTS_PRESERVED'],
      }
    }
    if (file.name === 'archive.json') {
      return {
        sourceKey: file.sourceKey,
        disposition: 'raw_preserved' as const,
        reasonCodes: ['JM_ARCHIVE_SNAPSHOT_PRESERVED', 'HISTORICAL_BUDGET_NOT_WRITTEN'],
      }
    }
    return {
      sourceKey: file.sourceKey,
      disposition: 'raw_preserved' as const,
      reasonCodes: ['JM_AUXILIARY_OR_MEDIA_PRESERVED'],
    }
  })
}
