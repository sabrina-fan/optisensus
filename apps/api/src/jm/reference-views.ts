import type { JmStore, JmProjectScope } from '../jm-store-types.js'
import type {
  JmReferenceHistoryEntry,
  JmReferenceProcessedRecord,
  JmReferenceSourceRecord,
  JmReferenceViewRecord,
  JmTaskReferenceRecord,
  JmWardrobeExtractionRecord,
} from './reference-types.js'
import type { JmAppearanceCopyRecord } from './reference-types.js'
import { referencesLocked, wardrobeUsages, type WardrobeUsage } from './reference-policy.js'
import { pendingReconfirmIndexes } from './reference-reconfirm.js'
import type { JmFirstSegmentSource, JmTaskRecord } from './types.js'

type AnyReference = JmTaskReferenceRecord | JmReferenceViewRecord

function referenceProcessedOf(
  processed: JmReferenceProcessedRecord | Omit<JmReferenceProcessedRecord, 'holderId'>,
): Record<string, unknown> {
  return {
    kind: processed.kind,
    platform_version_id: processed.platformVersionId,
    sha256: processed.sha256,
    byte_size: processed.byteSize,
    content_type: processed.contentType,
    file_name: processed.fileName,
    width: processed.width,
    height: processed.height,
    audio: processed.audio,
    version: processed.version,
    crop: processed.crop,
    trim: processed.trim,
  }
}

function referenceSourceOf(source: JmReferenceSourceRecord): Record<string, unknown> {
  return {
    kind: source.kind,
    platform_version_id: source.platformVersionId,
    sha256: source.sha256,
    byte_size: source.byteSize,
    content_type: source.contentType,
    file_name: source.fileName,
    width: source.width,
    height: source.height,
  }
}

function historyResponseOf(history: readonly JmReferenceHistoryEntry[]): Record<string, unknown>[] {
  return history.map((entry) => ({
    event: entry.event,
    revision: entry.revision,
    platform_version_id: entry.platformVersionId,
    at: entry.at,
    ...(entry.previousRevision === undefined ? {} : { previous_revision: entry.previousRevision }),
    ...(entry.staleSegmentIndexes === undefined
      ? {}
      : { stale_segment_indexes: [...entry.staleSegmentIndexes] }),
    ...(entry.sourceTaskId === undefined ? {} : { source_task_id: entry.sourceTaskId }),
    ...(entry.sourceRevision === undefined ? {} : { source_revision: entry.sourceRevision }),
  }))
}

export function referenceResponseOf(record: AnyReference): Record<string, unknown> {
  return {
    role: record.role,
    revision: record.revision,
    status: record.status,
    source: referenceSourceOf(record.source),
    processed: referenceProcessedOf(record.processed),
    history: historyResponseOf(record.history),
  }
}

export function storedReferenceRowOf(record: AnyReference): Record<string, unknown> {
  const holderId =
    'holderId' in record.processed && typeof record.processed.holderId === 'string'
      ? record.processed.holderId
      : ''
  const processed = referenceProcessedOf(record.processed)
  return {
    role: record.role,
    revision: record.revision,
    status: record.status,
    source: referenceSourceOf(record.source),
    processed: { ...processed, holder_id: holderId },
    history: historyResponseOf(record.history),
  }
}

export function extractionResponse(record: JmWardrobeExtractionRecord): Record<string, unknown> {
  return {
    id: record.id,
    cache_key: record.cacheKey,
    source_version_id: record.sourceVersionId,
    source_sha256: record.sourceSha256,
    crop_version: record.cropVersion,
    crop_region: { ...record.cropRegion },
    platform_version_id: record.platformVersionId,
    image_sha256: record.imageSha256,
    byte_size: record.byteSize,
    width: record.width,
    height: record.height,
    execution_id: record.executionId,
    extracted_at: record.extractedAt,
    quality: { ...record.quality },
  }
}

function firstSegmentSourceView(source: {
  platformVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number
  height: number
  boundAt: string
}): Record<string, unknown> {
  return {
    platform_version_id: source.platformVersionId,
    file_name: source.fileName,
    content_type: source.contentType,
    byte_size: source.byteSize,
    sha256: source.sha256,
    width: source.width,
    height: source.height,
    bound_at: source.boundAt,
  }
}

function appearanceCopyResponse(copy: JmAppearanceCopyRecord): Record<string, unknown> {
  return {
    copy_id: copy.id,
    source_task_id: copy.sourceTaskId,
    target_task_id: copy.targetTaskId,
    source_references: copy.sourceReferences.map((entry) => referenceResponseOf(entry)),
    target_references: copy.targetReferences.map((entry) => referenceResponseOf(entry)),
    prompt_history: copy.promptHistory.map((entry) => ({ ...entry })),
    budget: { ...copy.budget },
    segment_map: copy.segmentMap.map((entry) => ({ ...entry })),
    created_at: copy.createdAt,
  }
}

type FirstSegmentStaleness = {
  stale: boolean
  staleReason: string | null
  extraction: JmWardrobeExtractionRecord | null
}

function emptyFirstSegmentWardrobe(): Record<string, unknown> {
  return {
    enabled: false,
    ready: false,
    stale: false,
    stale_reason: null,
    source: null,
    extraction: null,
    usages: [],
  }
}

async function latestWardrobeState(
  store: JmStore,
  task: JmTaskRecord,
  scope: JmProjectScope,
  source: JmFirstSegmentSource | null,
): Promise<{
  sourceExtraction: JmWardrobeExtractionRecord | null
  latest: JmWardrobeExtractionRecord | null
}> {
  const sourceExtraction =
    source === null ? null : await store.latestWardrobeExtractionForSource(task.id, scope, source.sha256)
  const latest = sourceExtraction ?? (await store.latestWardrobeExtraction(task.id, scope))
  return { sourceExtraction, latest }
}

function firstSegmentStaleness(input: {
  source: JmFirstSegmentSource | null
  sourceExtraction: JmWardrobeExtractionRecord | null
  latest: JmWardrobeExtractionRecord | null
  usages: readonly WardrobeUsage[]
}): FirstSegmentStaleness {
  const { source, sourceExtraction, latest, usages } = input
  if (source !== null && sourceExtraction === null) {
    if (latest === null) return { stale: false, staleReason: null, extraction: null }
    return { stale: true, staleReason: 'first_segment_changed', extraction: null }
  }
  const staleUsage = usages.find((entry) => entry.stale)
  return {
    stale: staleUsage !== undefined,
    staleReason: staleUsage?.stale_reason ?? null,
    extraction: sourceExtraction,
  }
}

function wardrobeReady(
  source: JmFirstSegmentSource | null,
  sourceExtraction: JmWardrobeExtractionRecord | null,
): boolean {
  return source !== null && sourceExtraction !== null && sourceExtraction.sourceSha256 === source.sha256
}

function firstSegmentWardrobeView(input: {
  ready: boolean
  staleness: FirstSegmentStaleness
  source: JmFirstSegmentSource | null
  usages: WardrobeUsage[]
}): Record<string, unknown> {
  const { extraction, stale, staleReason } = input.staleness
  const { source } = input
  return {
    enabled: true,
    ready: input.ready,
    stale,
    stale_reason: staleReason,
    source: source === null ? null : firstSegmentSourceView(source),
    extraction: extraction === null ? null : extractionResponse(extraction),
    usages: input.usages,
  }
}

export async function firstSegmentWardrobeState(
  store: JmStore,
  task: JmTaskRecord,
  scope: JmProjectScope,
): Promise<Record<string, unknown>> {
  if (task.kind !== 'tour') return emptyFirstSegmentWardrobe()
  const source = task.tailFrameState?.source ?? null
  const usages = wardrobeUsages(task.segments)
  const { sourceExtraction, latest } = await latestWardrobeState(store, task, scope, source)
  const staleness = firstSegmentStaleness({ source, sourceExtraction, latest, usages })
  return firstSegmentWardrobeView({
    ready: wardrobeReady(source, sourceExtraction),
    staleness,
    source,
    usages,
  })
}

export async function referenceStateResponse(
  store: JmStore,
  task: JmTaskRecord,
  scope: JmProjectScope,
): Promise<Record<string, unknown>> {
  const records = await store.taskReferences(task.id, scope)
  const byRole = (role: string): Record<string, unknown> | null => {
    const record = records.find((entry) => entry.role === role)
    return record === undefined ? null : referenceResponseOf(record)
  }
  const copies = await store.appearanceCopiesForTask(task.id, scope)
  const source = task.tailFrameState?.source ?? null
  const extraction =
    task.kind === 'tour' && source !== null
      ? await store.latestWardrobeExtractionForSource(task.id, scope, source.sha256)
      : null
  const staleSegmentIndexes = pendingReconfirmIndexes({
    segments: task.segments,
    taskKind: task.kind,
    references: records,
    extraction,
    sourceSha256: source?.sha256 ?? null,
    now: '',
  })
  return {
    task_id: task.id,
    task_version: task.version,
    locked: referencesLocked(task),
    references: {
      person: byRole('person'),
      product: byRole('product'),
      scene_image: byRole('scene_image'),
      ...(task.kind === 'tour' ? { location: byRole('location') } : {}),
      wardrobe: byRole('wardrobe'),
    },
    first_segment_wardrobe: await firstSegmentWardrobeState(store, task, scope),
    pending_reconfirm_segment_indexes: staleSegmentIndexes,
    appearance_copies: copies.map((entry) => appearanceCopyResponse(entry)),
  }
}
