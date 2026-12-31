import { taskMoney } from './money.ts'
import type { JmTaskDeletionRecord } from './recycle-types.ts'
import type { PlatformUpload } from '../platform-assets.client.ts'
import { tailFrameView, type JmTailFrameView } from './tail-frame.ts'
import type {
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmLibraryUploadRecord,
  JmMediaRole,
  JmPaceMeasurementRecord,
  JmTaskMediaRecord,
  JmTaskRecord,
} from './types.ts'
import type { TourSettings } from './tour/types.ts'
import { tourTaskSummary, type JmTourTaskSummaryView } from '../jm-tour-views.ts'

type JmMediaView = {
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmLibraryView = {
  id: string
  name: string
  purpose: JmLibraryRecord['purpose']
  authorization: JmLibraryRecord['authorization']
  pace_profile: JmLibraryRecord['paceProfile']
  assetRevision: number
  ready: boolean
  media: { person: JmMediaView | null; voice: JmMediaView | null }
  createdAt: string
  updatedAt: string
}

export type JmLibraryTrashView = {
  id: string
  name: string
  deletedAt: string
}

type JmTaskMediaView = {
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  sourceLibraryId: string
  sourceLibraryName: string
  sourceLibraryRevision: number
  createdAt: string
  updatedAt: string
}

export type JmTaskView = {
  id: string
  projectId: string
  name: string
  kind: JmTaskRecord['kind']
  script: string
  scene: string
  speed: number
  budget: number
  credit_budget: number | null
  spent: number
  segments: JmTaskRecord['segments']
  duration_source: JmTaskRecord['durationSource']
  expected_seconds: JmTaskRecord['expectedSeconds']
  timing: JmTaskRecord['timing']
  pace_profile: JmTaskRecord['paceProfile']
  pace_analysis: JmTaskRecord['paceAnalysis']
  tour_settings: TourSettings | null
  tour: JmTourTaskSummaryView
  shooting_mode: JmTaskRecord['shootingMode']
  wardrobe: string
  tail_frame: JmTailFrameView
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmTaskRecord['modelParameters']
  media: { person: JmTaskMediaView | null; voice: JmTaskMediaView | null }
  version: number
  round_number: number
  round_key: string
  createdAt: string
  updatedAt: string
}

export type JmTaskSummaryView = {
  id: string
  projectId: string
  name: string
  kind: JmTaskRecord['kind']
  scriptLength: number
  sceneLength: number
  speed: number
  budget: number
  credit_budget: number | null
  spent: number
  version: number
  libraryId: string | null
  libraryName: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  media: { person: boolean; voice: boolean }
  round_number: number
  round_key: string
  createdAt: string
  updatedAt: string
}

export type JmUploadView = {
  uploadId: string
  libraryId: string
  role: JmMediaRole
  status: string
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: string
  partSizeBytes: number
  partCount: number
  uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
  expiresAt: string
  graceUntil: string
  uploadGrant?: NonNullable<PlatformUpload['uploadGrant']>
  versionId?: string
}

export type JmUploadRecordView = {
  uploadId: string
  libraryId: string
  role: JmMediaRole
  status: 'pending' | 'registered'
  fileName: string
  contentType: string
  byteSize: number
  createdAt: string
  updatedAt: string
}

export type JmReadGrantView = {
  url: string
  method: string
  expiresAt: string
  purpose: 'preview' | 'transfer'
  versionId: string
}

function mediaView(asset: JmLibraryAssetRecord): JmMediaView {
  return {
    role: asset.role,
    fileName: asset.fileName,
    contentType: asset.contentType,
    byteSize: asset.byteSize,
    sha256: asset.sha256,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  }
}

function mediaByRole<T extends { role: JmMediaRole }>(
  assets: readonly T[],
): { person: T | null; voice: T | null } {
  return {
    person: assets.find((asset) => asset.role === 'person') ?? null,
    voice: assets.find((asset) => asset.role === 'voice') ?? null,
  }
}

export function libraryView(
  library: JmLibraryRecord,
  assets: readonly JmLibraryAssetRecord[],
): JmLibraryView {
  const scoped = assets.filter((asset) => asset.libraryId === library.id)
  const pair = mediaByRole(scoped)
  return {
    id: library.id,
    name: library.name,
    purpose: library.purpose,
    authorization: library.authorization,
    pace_profile: library.paceProfile,
    assetRevision: library.assetRevision,
    ready: pair.person !== null && pair.voice !== null,
    media: {
      person: pair.person === null ? null : mediaView(pair.person),
      voice: pair.voice === null ? null : mediaView(pair.voice),
    },
    createdAt: library.createdAt,
    updatedAt: library.updatedAt,
  }
}

type JmTaskDeletionTraceView = {
  action: 'deleted' | 'restored' | 'purged'
  at: string
  version: number
}

export type JmTaskTrashEntryView = {
  id: string
  projectId: string
  name: string
  deletedAt: string
  version: number
  summary: JmTaskSummaryView
  trace: JmTaskDeletionTraceView[]
}

type JmCleanupReportView = {
  scanned: number
  markedVersions: number
  deletedVersions: number
  deletedObjects: number
  cleanedUploads: number
  cleanedWrites: number
  retained: number
}

export type JmPurgeResultView = {
  taskId: string
  alreadyPurged: boolean
  releasedHolds: number
  cleanup: JmCleanupReportView | null
  purgedAt: string
}

export function taskTrashEntryView(deletion: JmTaskDeletionRecord): JmTaskTrashEntryView {
  return {
    id: deletion.taskId,
    projectId: deletion.projectId,
    name: deletion.summary.name,
    deletedAt: deletion.deletedAt,
    version: deletion.summary.version,
    summary: deletion.summary,
    trace: deletion.trace.map((item) => ({
      action: item.action,
      at: item.at,
      version: item.version,
    })),
  }
}

export function trashView(library: JmLibraryRecord): JmLibraryTrashView {
  if (library.deletedAt === null) throw new Error('JM 回收站记录缺少删除时间')
  return { id: library.id, name: library.name, deletedAt: library.deletedAt }
}

function taskMediaView(media: JmTaskMediaRecord): JmTaskMediaView {
  return {
    role: media.role,
    fileName: media.fileName,
    contentType: media.contentType,
    byteSize: media.byteSize,
    sha256: media.sha256,
    sourceLibraryId: media.sourceLibraryId,
    sourceLibraryName: media.sourceLibraryName,
    sourceLibraryRevision: media.sourceLibraryRevision,
    createdAt: media.createdAt,
    updatedAt: media.updatedAt,
  }
}

export function taskView(task: JmTaskRecord, media: readonly JmTaskMediaRecord[]): JmTaskView {
  const pair = mediaByRole(media.filter((entry) => entry.taskId === task.id))
  return {
    id: task.id,
    projectId: task.projectId,
    name: task.name,
    kind: task.kind,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    ...taskMoney(task),
    credit_budget: task.creditBudget ?? null,
    spent: task.spent,
    segments: task.segments,
    duration_source: task.durationSource,
    expected_seconds: task.expectedSeconds,
    timing: task.timing,
    pace_profile: task.paceProfile,
    pace_analysis: task.paceAnalysis,
    tour_settings: task.tourSettings,
    tour: tourTaskSummary(task),
    shooting_mode: task.shootingMode,
    wardrobe: task.wardrobe,
    tail_frame: tailFrameView(task.tailFrameState),
    libraryId: task.libraryId,
    libraryName: task.libraryName,
    materialRevision: task.materialRevision,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
    media: {
      person: pair.person === null ? null : taskMediaView(pair.person),
      voice: pair.voice === null ? null : taskMediaView(pair.voice),
    },
    version: task.version,
    round_number: task.roundNumber,
    round_key: task.roundKey,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  }
}

export function taskSummaryView(task: JmTaskRecord, media: readonly JmTaskMediaRecord[]): JmTaskSummaryView {
  const pair = mediaByRole(media.filter((entry) => entry.taskId === task.id))
  return {
    id: task.id,
    projectId: task.projectId,
    name: task.name,
    kind: task.kind,
    scriptLength: task.script.length,
    sceneLength: task.scene.length,
    speed: task.speed,
    budget: task.budget,
    ...taskMoney(task),
    credit_budget: task.creditBudget ?? null,
    spent: task.spent,
    version: task.version,
    libraryId: task.libraryId,
    libraryName: task.libraryName,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    media: { person: pair.person !== null, voice: pair.voice !== null },
    round_number: task.roundNumber,
    round_key: task.roundKey,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  }
}

export function uploadView(upload: PlatformUpload, role: JmMediaRole, libraryId: string): JmUploadView {
  const grant = upload.uploadGrant
  return {
    uploadId: upload.uploadId,
    libraryId,
    role,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    retentionClass: upload.retentionClass,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: upload.uploadedParts.map((part) => ({
      partNumber: part.partNumber,
      byteSize: part.byteSize,
      sha256: part.sha256,
    })),
    expiresAt: upload.expiresAt,
    graceUntil: upload.graceUntil,
    ...(grant === undefined ? {} : { uploadGrant: grant }),
    ...(upload.versionId === undefined ? {} : { versionId: upload.versionId }),
  }
}

export function uploadRecordView(upload: JmLibraryUploadRecord): JmUploadRecordView {
  return {
    uploadId: upload.id,
    libraryId: upload.libraryId,
    role: upload.role,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    createdAt: upload.createdAt,
    updatedAt: upload.updatedAt,
  }
}

export function readGrantView(
  grant: { url: string; method: string; expiresAt: string; purpose: string; versionId: string },
  purpose: 'preview' | 'transfer',
): JmReadGrantView {
  return {
    url: grant.url,
    method: grant.method,
    expiresAt: grant.expiresAt,
    purpose,
    versionId: grant.versionId,
  }
}

export type JmPaceMeasurementView = {
  id: string
  taskId: string
  analysisId: string | null
  status: JmPaceMeasurementRecord['status']
  profileKey: string
  speed: number | null
  spokenCharacters: number | null
  effectiveMs: number | null
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
}

export function paceMeasurementView(record: JmPaceMeasurementRecord): JmPaceMeasurementView {
  return {
    id: record.id,
    taskId: record.taskId,
    analysisId: record.analysisId,
    status: record.status,
    profileKey: record.profileKey,
    speed: record.speed,
    spokenCharacters: record.spokenCharacters,
    effectiveMs: record.effectiveMs,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt,
  }
}
