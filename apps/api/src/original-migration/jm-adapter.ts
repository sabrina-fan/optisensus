import { randomUUID } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { JmJsonObject, JmMediaRole, JmPurpose, JmShootingMode, JmTaskRecord } from '../jm/types.ts'
import { libraryMediaHolderId, taskMediaHolderId } from '../jm/types.ts'
import { uploadMediaVersion } from '../imports-upload.ts'
import type { AdapterContext, AdapterMapping, AdapterResult } from './adapter-types.ts'
import {
  manifestFile,
  metrics,
  preservedResult,
  referenceDigest,
  safeErrorCode,
  target,
} from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import type { CatalogFile } from './catalog-types.ts'
import { jmDraftId, jmLibraryId, jmProjectId, jmTaskId, mediaTypeForExtension, roleOf } from './jm-ids.ts'
import { ownerNamespaceFor, type MigrationTarget } from './types.ts'
import {
  dateOr,
  deterministicId,
  digestJson,
  finiteNonNegative,
  finitePositive,
  isRecord,
  recordArray,
  safeFieldPath,
  sanitizeValue,
  sha256,
  text,
} from './util.ts'

type JsonObject = Record<string, unknown>

type TaskSnapshot = {
  file: CatalogFile
  directory: string
  data: JsonObject
  sourceTaskId: string
  roundNumber: number
  roundKey: string
  status: string
  updated: string
}

function jsonObject(bytes: Buffer): JsonObject | null {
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

async function taskSnapshots(files: readonly CatalogFile[]): Promise<TaskSnapshot[]> {
  const snapshots: TaskSnapshot[] = []
  for (const file of files) {
    if (file.name !== 'task.json') continue
    const data = jsonObject(await readVerifiedSourceFile(file))
    if (data === null) continue
    const sourceTaskId = text(data.id, `snapshot-${file.digest.slice(0, 16)}`)
    const roundNumber = finitePositive(data.round_number, 1)
    snapshots.push({
      file,
      directory: dirname(file.absolutePath),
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

function primarySnapshot(snapshots: readonly TaskSnapshot[]): TaskSnapshot | null {
  return (
    [...snapshots].sort((left, right) => snapshotRank(right).localeCompare(snapshotRank(left)))[0] ?? null
  )
}

function sanitizedRecord(value: unknown, path: string, unmapped: string[]): JsonObject {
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

function normalizedTiming(value: unknown, unmapped: string[]): JmTaskRecord['timing'] {
  if (value === null || value === undefined) return null
  const raw = sanitizedRecord(value, 'timing', unmapped)
  if (
    typeof raw.source !== 'string' ||
    typeof raw.total_seconds !== 'number' ||
    !Number.isFinite(raw.total_seconds) ||
    typeof raw.segments !== 'number' ||
    !Number.isFinite(raw.segments) ||
    typeof raw.speech_rate !== 'number' ||
    !Number.isFinite(raw.speech_rate)
  ) {
    unmapped.push('timing')
    return null
  }
  for (const key of Object.keys(raw)) {
    if (!TIMING_KEYS.has(key)) unmapped.push(`timing.${safeFieldPath(key)}`)
  }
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
    typeof raw.speed !== 'number' ||
    !Number.isFinite(raw.speed) ||
    typeof raw.sample_seconds !== 'number' ||
    !Number.isFinite(raw.sample_seconds) ||
    typeof raw.spoken_characters !== 'number' ||
    !Number.isFinite(raw.spoken_characters) ||
    typeof raw.source !== 'string' ||
    typeof raw.note !== 'string' ||
    typeof raw.analysis_id !== 'string' ||
    typeof raw.profile_key !== 'string'
  ) {
    unmapped.push('pace_profile')
    return null
  }
  for (const key of Object.keys(raw)) {
    if (!PACE_PROFILE_KEYS.has(key)) unmapped.push(`pace_profile.${safeFieldPath(key)}`)
  }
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

function taskInput(context: AdapterContext, snapshot: TaskSnapshot, unmapped: string[]) {
  const data = snapshot.data
  const timing = normalizedTiming(data.timing, unmapped)
  const paceProfile = normalizedPaceProfile(data.pace_profile, unmapped)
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
  for (const key of Object.keys(data)) {
    if (!mappedKeys.has(key)) unmapped.push(`task.${safeFieldPath(key)}`)
  }
  for (const key of ['budget', 'spent']) {
    if (key in data) unmapped.push(`task.${key}`)
  }
  return {
    id: jmTaskId(snapshot.sourceTaskId),
    scope: {
      workspaceId: context.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
      workbench: 'jm' as const,
      projectId: jmProjectId(snapshot.sourceTaskId),
    },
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

function resolveUnitFile(files: readonly CatalogFile[], reference: string): CatalogFile | null {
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

function taskReferenceDigests(
  snapshot: TaskSnapshot,
  unitFiles: readonly CatalogFile[],
  sourceFiles: readonly CatalogFile[],
): {
  references: string[]
  missing: string[]
} {
  const values = [snapshot.data.output, snapshot.data.finished_file]
  const references: string[] = []
  const missing: string[] = []
  for (const value of values) {
    if (typeof value !== 'string' || value.length === 0) continue
    references.push(referenceDigest(value))
    if (resolveTaskReference(unitFiles, sourceFiles, value) === null) {
      missing.push(referenceDigest(value))
    }
  }
  return { references, missing }
}

async function mapLibraryToTask(
  context: AdapterContext,
  snapshot: TaskSnapshot,
  task: JmTaskRecord,
): Promise<boolean> {
  const store = context.deps.jm
  const sourceLibraryId = typeof snapshot.data.library_id === 'string' ? snapshot.data.library_id : null
  if (store === undefined || sourceLibraryId === null) return false
  const libraryScope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm' as const,
  }
  const taskScope = {
    ...libraryScope,
    projectId: jmProjectId(snapshot.sourceTaskId),
  }
  const libraryId = jmLibraryId(sourceLibraryId)
  const library = await store.libraryById(libraryId, libraryScope)
  if (library === null) return false
  const media = []
  for (const role of ['person', 'voice'] as const) {
    const asset = await store.assetFor(libraryId, role, libraryScope)
    if (asset === null) continue
    media.push({
      compensationOutboxId: `obx_${randomUUID()}`,
      role,
      platformVersionId: asset.platformVersionId,
      fileName: asset.fileName,
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      sha256: asset.sha256,
      releaseOutboxId: `obx_${randomUUID()}`,
    })
  }
  if (media.length === 0) return false
  const materialRevision = sha256(
    JSON.stringify(media.map((item) => ({ role: item.role, sha256: item.sha256 }))),
  ).slice(0, 16)
  const currentMedia = await store.taskMediaFor(task.id, taskScope)
  const alreadyApplied =
    task.libraryId === libraryId &&
    task.libraryName === library.name &&
    task.materialRevision === materialRevision &&
    media.every((item) =>
      currentMedia.some(
        (row) =>
          row.role === item.role &&
          row.platformVersionId === item.platformVersionId &&
          row.sha256 === item.sha256,
      ),
    )
  await reconcileTaskMediaOutbox(context, task.id, currentMedia)
  if (alreadyApplied) return true
  await store.applyLibraryToTask({
    taskId: task.id,
    expectedTaskVersion: task.version,
    acquireHold: (versionId, holderId) =>
      context.deps.platform.acquireHold(
        {
          ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
          actorId: context.scope.userId,
        },
        versionId,
        holderId,
      ),
    libraryId,
    libraryName: library.name,
    libraryRevision: library.assetRevision,
    materialRevision,
    media,
    scope: {
      ...taskScope,
    },
    now: context.now,
  })
  return true
}

async function reconcileTaskMediaOutbox(
  context: AdapterContext,
  taskId: string,
  currentMedia: readonly { role: JmMediaRole; platformVersionId: string }[],
): Promise<void> {
  const store = context.deps.jm
  if (store === undefined) return
  const pending = await store.pendingOutbox({
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm',
  })
  const roles = new Map([
    [taskMediaHolderId(taskId, 'person'), 'person' as const],
    [taskMediaHolderId(taskId, 'voice'), 'voice' as const],
  ])
  const caller = {
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    actorId: context.scope.userId,
  }
  for (const entry of pending) {
    const role = roles.get(entry.holderId)
    if (role === undefined) continue
    const owner = `original-migration:${taskId}`
    const claimed = await store.claimOutboxLease(
      entry.id,
      owner,
      context.now,
      new Date(context.now.getTime() + 30_000),
    )
    if (claimed === null) continue
    const fence = { owner, token: claimed.leaseToken }
    try {
      const referenced = currentMedia.some(
        (media) => media.role === role && media.platformVersionId === entry.platformVersionId,
      )
      if (!referenced) {
        await context.deps.platform.releaseHold(caller, entry.platformVersionId, entry.holderId)
      }
      const done = await store.markOutboxDone(entry.id, context.now, { fence })
      if (!done) {
        await store
          .releaseOutboxLease(entry.id, owner, context.now, claimed.leaseToken)
          .catch(() => undefined)
      }
    } catch (error) {
      await store.releaseOutboxLease(entry.id, owner, context.now, claimed.leaseToken).catch(() => undefined)
      throw error
    }
  }
}

async function mapDrafts(input: {
  context: AdapterContext
  snapshots: readonly TaskSnapshot[]
  task: JmTaskRecord
  sourceTaskId: string
  unmapped: string[]
}): Promise<{ mappings: AdapterMapping[]; targets: MigrationTarget[]; mapped: number }> {
  const { context, task, sourceTaskId, unmapped } = input
  const store = context.deps.jm
  if (store === undefined) return { mappings: [], targets: [], mapped: 0 }
  const mappings: AdapterMapping[] = []
  const targets: MigrationTarget[] = []
  let mapped = 0
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm' as const,
    projectId: jmProjectId(sourceTaskId),
  }
  for (const file of context.unit.files.filter((entry) => entry.name === '编辑草稿.json')) {
    const data = jsonObject(await readVerifiedSourceFile(file))
    if (data === null) {
      unmapped.push('editor_draft_unparseable')
      continue
    }
    const checkpoint = text(data.checkpoint, `checkpoint-${file.digest.slice(0, 16)}`)
    try {
      const existing = await store.draftByCheckpoint(task.id, checkpoint, scope)
      const draftId = jmDraftId(task.id, checkpoint, file.digest)
      const record =
        existing ??
        (await store.createDraft({
          id: draftId,
          taskId: task.id,
          scope,
          roundKey: text(data.round, task.roundKey),
          version: finitePositive(data.version, 1),
          baseline: text(data.baseline, ''),
          snapshot: sanitizedRecord(
            data.snapshot,
            'editor_draft.snapshot',
            unmapped,
          ) as unknown as JmJsonObject,
          pending: data.pending === true,
          editedAt: finiteNonNegative(data.edited_at, 0),
          checkpoint,
          savedAt: dateOr(data.saved_at, context.now),
          createdByUserId: context.scope.userId,
          now: context.now,
        }))
      mapped += 1
      mappings.push({
        sourceKey: file.sourceKey,
        targetKind: 'jm_editor_draft',
        targetId: record.id,
        status: existing === null ? 'created' : 'reused',
        reasonCodes: ['EDITOR_DRAFT_MAPPED', 'PENDING_DOES_NOT_OVERWRITE_TASK'],
      })
      targets.push(target('jm_editor_draft', record.id, existing === null ? 'created' : 'reused', 'retained'))
    } catch (error) {
      unmapped.push(`editor_draft_write_${safeErrorCode(error)}`)
    }
  }
  return { mappings, targets, mapped }
}

export async function runJmTaskAdapter(context: AdapterContext): Promise<AdapterResult> {
  const store = context.deps.jm
  const snapshots = await taskSnapshots(context.unit.files)
  const primary = primarySnapshot(snapshots)
  if (store === undefined || primary === null) {
    return preservedResult({
      unit: context.unit,
      metrics: metrics([['task_snapshots', snapshots.length]]),
      reasonCodes: ['JM_TASK_NOT_MAPPED', 'ORIGINAL_RETAINED'],
    })
  }
  const unmapped: string[] = []
  const mappings: AdapterMapping[] = []
  const targets: MigrationTarget[] = []
  const missing: string[] = []
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm' as const,
    projectId: jmProjectId(primary.sourceTaskId),
  }
  let task = await store.taskById(jmTaskId(primary.sourceTaskId), scope)
  const created = task === null
  if (task === null) {
    try {
      task = await store.createTask(taskInput(context, primary, unmapped))
    } catch (error) {
      return preservedResult({
        unit: context.unit,
        metrics: metrics([['task_snapshots', snapshots.length]]),
        reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'],
      })
    }
  }
  mappings.push({
    sourceKey: primary.file.sourceKey,
    targetKind: 'jm_task',
    targetId: task.id,
    status: created ? 'created' : 'reused',
    reasonCodes: ['JM_TASK_MAPPED', 'HISTORICAL_BUDGET_NOT_WRITTEN'],
  })
  targets.push(target('jm_task', task.id, created ? 'created' : 'reused', 'retained'))
  let libraryApplied = false
  try {
    libraryApplied = await mapLibraryToTask(context, primary, task)
  } catch (error) {
    unmapped.push(`library_apply_${safeErrorCode(error)}`)
  }
  const drafts = await mapDrafts({ context, snapshots, task, sourceTaskId: primary.sourceTaskId, unmapped })
  mappings.push(...drafts.mappings)
  targets.push(...drafts.targets)
  const snapshotsMapped: AdapterMapping[] = []
  let outputReferences = 0
  let finishedFileReferences = 0
  for (const snapshot of snapshots) {
    const refs = taskReferenceDigests(snapshot, context.unit.files, context.sourceFiles)
    missing.push(...refs.missing)
    if (typeof snapshot.data.output === 'string' && snapshot.data.output.length > 0) outputReferences += 1
    if (typeof snapshot.data.finished_file === 'string' && snapshot.data.finished_file.length > 0) {
      finishedFileReferences += 1
    }
    const candidate = {
      sourceTaskIdHash: sha256(snapshot.sourceTaskId).slice(0, 24),
      sourceDigest: snapshot.file.digest,
      roundNumber: snapshot.roundNumber,
      roundKeyHash: sha256(snapshot.roundKey).slice(0, 24),
      status: snapshot.status,
      segmentCount: recordArray(snapshot.data.segments).length,
      outputReferenceDigests: refs.references,
      budgetExcluded: true,
    }
    const candidateBytes = Buffer.from(JSON.stringify(candidate))
    await context.artifacts.put('sanitized', candidateBytes, false)
    const candidateId = deterministicId('jms', digestJson(candidate), 24)
    snapshotsMapped.push({
      sourceKey: snapshot.file.sourceKey,
      targetKind: 'jm_task_snapshot',
      targetId: candidateId,
      status: 'candidate',
      reasonCodes: ['TASK_SNAPSHOT_PRESERVED', 'FINISHED_AND_OUTPUT_INDEXED'],
    })
  }
  mappings.push(...snapshotsMapped)
  let archiveSegments = 0
  const archiveFiles = context.unit.files.filter((file) => file.name === 'archive.json')
  for (const file of archiveFiles) {
    const data = jsonObject(await readVerifiedSourceFile(file))
    if (data === null) {
      unmapped.push('archive_json_unparseable')
      continue
    }
    const references: string[] = []
    for (const key of ['output', 'finished_file'] as const) {
      const value = data[key]
      if (typeof value !== 'string' || value.length === 0) continue
      if (key === 'output') outputReferences += 1
      else finishedFileReferences += 1
      references.push(referenceDigest(value))
      if (resolveTaskReference(context.unit.files, context.sourceFiles, value) === null) {
        missing.push(referenceDigest(value))
      }
    }
    const segments = recordArray(data.segments).length
    archiveSegments += segments
    const candidate = {
      schema: 'original-migration.jm-archive-snapshot@1',
      sourceDigest: file.digest,
      status: text(data.status, 'unknown'),
      segmentCount: segments,
      outputReferenceDigests: references,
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
  const fileOutcomes = context.unit.files.map((file) => {
    if (file.sourceKey === primary.file.sourceKey) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['JM_TASK_MAPPED'],
        targetKind: 'jm_task',
        targetId: task!.id,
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
  const mediaFiles = context.unit.files.filter((file) =>
    ['mp4', 'mov', 'wav', 'mp3', 'png', 'jpg', 'jpeg', 'webp'].includes(file.extension),
  ).length
  return {
    status: 'mapped',
    metrics: metrics([
      ['task_snapshots', snapshots.length],
      ['tasks', 1],
      [
        'segments',
        snapshots.reduce((total, snapshot) => total + recordArray(snapshot.data.segments).length, 0),
      ],
      [
        'completed_snapshots',
        snapshots.filter((snapshot) => snapshot.status === 'complete' || snapshot.status === 'completed')
          .length,
      ],
      [
        'draft_snapshots',
        snapshots.filter((snapshot) => snapshot.status !== 'complete' && snapshot.status !== 'completed')
          .length,
      ],
      ['drafts_mapped', drafts.mapped],
      ['media_files_preserved', mediaFiles],
      ['library_applied', libraryApplied ? 1 : 0],
      ['archive_snapshots', archiveFiles.length],
      ['archive_segments', archiveSegments],
      ['output_references', outputReferences],
      ['finished_file_references', finishedFileReferences],
    ]),
    targets,
    mappings,
    fileOutcomes,
    missingReferenceDigests: [...new Set(missing)].sort(),
    unmappedFields: [...new Set(unmapped)].sort(),
    reasonCodes: ['JM_TASK_MAPPED', 'HISTORICAL_BUDGET_NOT_WRITTEN', 'ORIGINAL_PRESERVED'],
    originalPreserved: true,
  }
}

async function ensureLibrary(context: AdapterContext, sourceLibraryId: string, data: JsonObject) {
  const store = context.deps.jm
  if (store === undefined) throw new Error('JM_STORE_UNAVAILABLE')
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm' as const,
  }
  const id = jmLibraryId(sourceLibraryId)
  const existing = await store.libraryById(id, scope)
  if (existing !== null) return { library: existing, created: false }
  const library = await store.createLibrary({
    id,
    scope,
    name: text(data.name, sourceLibraryId),
    purpose: 'narration',
    authorization: { allowedProjects: 'all', externalTransmission: false, validUntil: null },
    createdByUserId: context.scope.userId,
    now: dateOr(data.created, context.now),
  })
  return { library, created: true }
}

async function mapLibraryAsset(input: {
  context: AdapterContext
  libraryId: string
  role: JmMediaRole
  file: CatalogFile
}): Promise<'created' | 'reused'> {
  const { context, libraryId, role, file } = input
  const store = context.deps.jm
  if (store === undefined) throw new Error('JM_STORE_UNAVAILABLE')
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm' as const,
  }
  const bytes = await readVerifiedSourceFile(file)
  const digest = sha256(bytes)
  const existingAsset = await store.assetFor(libraryId, role, scope)
  if (existingAsset !== null && existingAsset.sha256 === digest) return 'reused'
  const contentType = mediaTypeForExtension(file.extension)
  const caller = {
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    actorId: context.scope.userId,
  }
  const uploaded = await uploadMediaVersion(
    context.deps.platform,
    caller,
    { name: file.name, mimeType: contentType, bytes: bytes.byteLength, sha256: digest, data: bytes },
    context.deps.platform.uploadPart,
    { retentionClass: 'original' },
  )
  const holderId = libraryMediaHolderId(libraryId, role)
  await context.deps.platform.acquireHold(caller, uploaded.platformVersionId, holderId)
  const uploadId = deterministicId('jmu', sha256(`${libraryId}:${role}:${digest}`), 24)
  const existingUpload = await store.uploadById(uploadId, libraryId, scope)
  const upload =
    existingUpload ??
    (await store.createUpload({
      id: uploadId,
      libraryId,
      role,
      fileName: file.name,
      contentType,
      byteSize: bytes.byteLength,
      scope,
      createdByUserId: context.scope.userId,
      now: context.now,
    }))
  if (upload.status === 'registered' && existingAsset?.sha256 !== digest)
    throw new Error('JM_UPLOAD_REGISTERED_WITHOUT_ASSET')
  await store.completeLibraryAsset({
    uploadId,
    libraryId,
    role,
    fileName: file.name,
    contentType,
    byteSize: bytes.byteLength,
    sha256: digest,
    platformVersionId: uploaded.platformVersionId,
    assetId: deterministicId('jma', sha256(`${libraryId}:${role}:${digest}`), 24),
    releaseOutboxId: deterministicId('obx', sha256(`${libraryId}:${role}:${digest}:release`), 24),
    scope,
    now: context.now,
  })
  return 'created'
}

export async function runJmLibraryAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  const data = jsonObject(await readVerifiedSourceFile(file))
  if (data === null)
    return preservedResult({
      unit: context.unit,
      reasonCodes: ['JM_LIBRARY_UNPARSEABLE', 'ORIGINAL_RETAINED'],
    })
  const sourceLibraryId = text(data.id, file.sourceKey)
  const assets = isRecord(data.assets) ? data.assets : {}
  const unmapped: string[] = []
  for (const key of Object.keys(data)) {
    if (!['id', 'name', 'created', 'assets'].includes(key)) unmapped.push(`library.${key}`)
  }
  for (const key of Object.keys(assets)) if (roleOf(key) === null) unmapped.push(`library.assets.${key}`)
  let libraryResult: Awaited<ReturnType<typeof ensureLibrary>>
  try {
    libraryResult = await ensureLibrary(context, sourceLibraryId, data)
  } catch (error) {
    return preservedResult({
      unit: context.unit,
      unmappedFields: unmapped,
      reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'],
    })
  }
  const mappings: AdapterMapping[] = [
    {
      sourceKey: file.sourceKey,
      targetKind: 'jm_library',
      targetId: libraryResult.library.id,
      status: libraryResult.created ? 'created' : 'reused',
      reasonCodes: ['JM_LIBRARY_MAPPED'],
    },
  ]
  const targets: MigrationTarget[] = [
    target('jm_library', libraryResult.library.id, libraryResult.created ? 'created' : 'reused', 'removed'),
  ]
  const missing: string[] = []
  const matchedFiles = new Set<string>()
  let mappedAssets = 0
  for (const [key, value] of Object.entries(assets)) {
    const role = roleOf(key)
    if (role === null || typeof value !== 'string' || value.length === 0) continue
    const assetFile = resolveUnitFile(context.unit.files, value)
    if (assetFile === null) {
      missing.push(referenceDigest(value))
      continue
    }
    matchedFiles.add(assetFile.sourceKey)
    try {
      const status = await mapLibraryAsset({
        context,
        libraryId: libraryResult.library.id,
        role,
        file: assetFile,
      })
      mappedAssets += 1
      mappings.push({
        sourceKey: assetFile.sourceKey,
        targetKind: 'jm_library_asset',
        targetId: `${libraryResult.library.id}:${role}`,
        status,
        reasonCodes: ['JM_LIBRARY_MEDIA_MAPPED'],
      })
    } catch (error) {
      unmapped.push(`library_asset_${safeErrorCode(error)}`)
    }
  }
  const fileOutcomes = context.unit.files.map((entry) => {
    if (entry.sourceKey === file.sourceKey) {
      return {
        sourceKey: entry.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['JM_LIBRARY_MAPPED'],
        targetKind: 'jm_library',
        targetId: libraryResult.library.id,
      }
    }
    if (matchedFiles.has(entry.sourceKey)) {
      return {
        sourceKey: entry.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['JM_LIBRARY_MEDIA_MAPPED'],
      }
    }
    return {
      sourceKey: entry.sourceKey,
      disposition: 'raw_preserved' as const,
      reasonCodes: ['ORIGINAL_PRESERVED'],
    }
  })
  return {
    status: 'mapped',
    metrics: metrics([
      ['libraries', 1],
      ['library_assets', mappedAssets],
      ['missing_assets', missing.length],
    ]),
    targets,
    mappings,
    fileOutcomes,
    missingReferenceDigests: [...new Set(missing)].sort(),
    unmappedFields: [...new Set(unmapped)].sort(),
    reasonCodes: ['JM_LIBRARY_MAPPED', 'ORIGINAL_PRESERVED'],
    originalPreserved: true,
  }
}

export async function runJmAuxiliaryAdapter(context: AdapterContext): Promise<AdapterResult> {
  const names = context.unit.files.map((file) => file.name)
  const histories = context.unit.files.filter((file) => file.name === '编辑草稿历史.jsonl')
  let historyLines = 0
  for (const file of histories) {
    const body = (await readVerifiedSourceFile(file)).toString('utf8')
    historyLines += body.split(/\r?\n/u).filter((line) => line.trim().length > 0).length
  }
  return preservedResult({
    unit: context.unit,
    metrics: metrics([
      ['settings_files', names.filter((name) => name === 'settings.json').length],
      ['archive_files', names.filter((name) => name === 'archive.json').length],
      ['draft_history_files', histories.length],
      ['draft_history_entries', historyLines],
      ['speech_check_files', names.filter((name) => name.endsWith('口播检查.json')).length],
      ['proofread_files', names.filter((name) => name === '文案识别校对.json').length],
      [
        'transcript_files',
        names.filter((name) => name === '提取文案.txt' || /重新识别前文案/u.test(name)).length,
      ],
    ]),
    unmappedFields: ['jm_settings_non_default_fields', 'historical_budget_not_written'],
    reasonCodes: ['JM_AUXILIARY_PRESERVED', 'HISTORICAL_BUDGET_NOT_WRITTEN', 'NO_AUTOMATIC_RESUME'],
  })
}

export async function runJmOutputAdapter(context: AdapterContext): Promise<AdapterResult> {
  const mediaFiles = context.unit.files.filter((file) =>
    ['mp4', 'mov', 'webm', 'mkv', 'mp3', 'wav', 'm4a'].includes(file.extension),
  )
  return preservedResult({
    unit: context.unit,
    metrics: metrics([
      ['outputs', mediaFiles.length],
      ['media_files', mediaFiles.length],
      ['bytes', mediaFiles.reduce((total, file) => total + file.bytes, 0)],
    ]),
    reasonCodes: ['JM_FINAL_OUTPUT_PRESERVED', 'HISTORICAL_DELIVERABLE_NOT_REEXPORTED', 'ORIGINAL_PRESERVED'],
  })
}

export async function runJmAdapter(context: AdapterContext): Promise<AdapterResult> {
  if (context.unit.kind === 'jm-task') return runJmTaskAdapter(context)
  if (context.unit.kind === 'jm-library') return runJmLibraryAdapter(context)
  if (context.unit.kind === 'jm-output') return runJmOutputAdapter(context)
  return runJmAuxiliaryAdapter(context)
}
