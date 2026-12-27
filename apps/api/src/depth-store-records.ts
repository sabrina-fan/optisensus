import { rowDate, rowNumber, rowOptionalDate, rowOptionalText, rowText } from './asset-records.js'
import type { DepthCameraKey, DepthJobResult, DepthJobStatus, DepthTrigger } from './depth/types.js'
import type {
  DepthArtifactRecord,
  DepthCanvasRecord,
  DepthHoldOutboxRecord,
  DepthInvocationRecord,
  DepthInvocationStatus,
  DepthJobError,
  DepthJobRecord,
} from './depth-store-types.js'

export type Row = Record<string, unknown>

const TRIGGERS: readonly DepthTrigger[] = ['canvas', 'remake']
const STATUSES: readonly DepthJobStatus[] = ['pending', 'succeeded', 'failed', 'cancelled', 'timed_out']
const INVOCATION_STATUSES: readonly DepthInvocationStatus[] = [
  'not_submitted',
  'pending',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'interrupted',
  'unknown',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {}
}

function triggerOf(value: unknown): DepthTrigger {
  return TRIGGERS.includes(value as DepthTrigger) ? (value as DepthTrigger) : 'canvas'
}

function statusOf(value: unknown): DepthJobStatus {
  return STATUSES.includes(value as DepthJobStatus) ? (value as DepthJobStatus) : 'pending'
}

function invocationStatusOf(value: unknown): DepthInvocationStatus {
  return INVOCATION_STATUSES.includes(value as DepthInvocationStatus)
    ? (value as DepthInvocationStatus)
    : 'unknown'
}

function errorOf(value: unknown): DepthJobError | null {
  if (!isRecord(value) || typeof value.code !== 'string' || typeof value.message !== 'string') {
    return null
  }
  return {
    code: value.code,
    message: value.message,
    ...(optionalText(value.reason) === undefined ? {} : { reason: optionalText(value.reason)! }),
    ...(typeof value.status === 'number' ? { status: value.status } : {}),
  }
}

function cameraMotionOf(value: unknown): DepthCameraKey[] {
  if (!Array.isArray(value)) return []
  const keys: DepthCameraKey[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    if (typeof item.frame !== 'number' || typeof item.dx !== 'number' || typeof item.dy !== 'number') {
      continue
    }
    keys.push({ frame: item.frame, dx: item.dx, dy: item.dy })
  }
  return keys
}

function invocationOf(value: unknown): DepthInvocationRecord | null {
  if (!isRecord(value)) return null
  if (
    typeof value.segmentIndex !== 'number' ||
    typeof value.startFrame !== 'number' ||
    typeof value.endFrame !== 'number' ||
    typeof value.frameCount !== 'number'
  ) {
    return null
  }
  return {
    segmentIndex: value.segmentIndex,
    startFrame: value.startFrame,
    endFrame: value.endFrame,
    frameCount: value.frameCount,
    status: invocationStatusOf(value.status),
    ...(optionalText(value.invocationId) === undefined
      ? {}
      : { invocationId: optionalText(value.invocationId)! }),
    ...(optionalText(value.errorCode) === undefined ? {} : { errorCode: optionalText(value.errorCode)! }),
    ...(optionalText(value.errorMessage) === undefined
      ? {}
      : { errorMessage: optionalText(value.errorMessage)! }),
    ...(optionalText(value.cancelErrorCode) === undefined
      ? {}
      : { cancelErrorCode: optionalText(value.cancelErrorCode)! }),
  }
}

function invocationsOf(value: unknown): DepthInvocationRecord[] {
  if (!Array.isArray(value)) return []
  return value.map(invocationOf).filter((item): item is DepthInvocationRecord => item !== null)
}

function resultOf(value: unknown): DepthJobResult | null {
  if (!isRecord(value)) return null
  return value as unknown as DepthJobResult
}

function writebackOf(value: unknown): unknown {
  return value === undefined ? null : value
}

function jobInterval(row: Row): number {
  if (!Object.hasOwn(jsonRecord(row.parametersJson), 'videoDepth')) return rowNumber(row, 'frameIntervalMs')
  const work = jsonRecord(jsonRecord(row.requestJson).work)
  const timeline = jsonRecord(work.timeline)
  if (timeline.fpsNumerator !== 30 || timeline.fpsDenominator !== 1 || timeline.frameCount !== row.frameCount)
    throw new Error('深度工作片时间轴与记录不一致')
  return (1000 * timeline.fpsDenominator) / timeline.fpsNumerator
}

export function toJobRecord(row: Row): DepthJobRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: rowText(row, 'projectId'),
    trigger: triggerOf(row.trigger),
    sourceAssetId: rowText(row, 'sourceAssetId'),
    sourceVersionId: rowText(row, 'sourceVersionId'),
    sourceSha256: rowText(row, 'sourceSha256'),
    sourceMediaType: rowText(row, 'sourceMediaType'),
    canvasId: rowOptionalText(row, 'canvasId'),
    sourceNodeId: rowOptionalText(row, 'sourceNodeId'),
    canvasBaseVersion: typeof row.canvasBaseVersion === 'number' ? row.canvasBaseVersion : null,
    referenceId: rowOptionalText(row, 'referenceId'),
    idempotencyKey: rowText(row, 'idempotencyKey'),
    requestHash: rowText(row, 'requestHash'),
    request: row.requestJson,
    status: statusOf(row.status),
    purpose: rowText(row, 'purpose'),
    profileKey: rowText(row, 'profileKey'),
    parameters: jsonRecord(row.parametersJson),
    frameCount: rowNumber(row, 'frameCount'),
    frameIntervalMs: jobInterval(row),
    segmentFrameLimit: rowNumber(row, 'segmentFrameLimit'),
    segmentOverlapFrames: rowNumber(row, 'segmentOverlapFrames'),
    includeMotionTrack: row.includeMotionTrack !== false,
    cameraMotion: cameraMotionOf(row.cameraMotionJson),
    invocations: invocationsOf(row.invocationsJson),
    result: resultOf(row.resultJson),
    error: errorOf(row.errorJson),
    writeback: writebackOf(row.writebackJson),
    createdByUserId: rowText(row, 'createdByUserId'),
    deadlineAt: rowDate(row, 'deadlineAt'),
    submittedAt: rowOptionalDate(row, 'submittedAt'),
    completedAt: rowOptionalDate(row, 'completedAt'),
    cancelRequestedAt: rowOptionalDate(row, 'cancelRequestedAt'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function jobData(record: DepthJobRecord, dbNull: object): Row {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    trigger: record.trigger,
    sourceAssetId: record.sourceAssetId,
    sourceVersionId: record.sourceVersionId,
    sourceSha256: record.sourceSha256,
    sourceMediaType: record.sourceMediaType,
    canvasId: record.canvasId,
    sourceNodeId: record.sourceNodeId,
    canvasBaseVersion: record.canvasBaseVersion,
    referenceId: record.referenceId,
    idempotencyKey: record.idempotencyKey,
    requestHash: record.requestHash,
    requestJson: record.request,
    status: record.status,
    purpose: record.purpose,
    profileKey: record.profileKey,
    parametersJson: record.parameters,
    frameCount: record.frameCount,
    // 旧列仅存最接近的整毫秒，逐帧定位使用工作片时间轴或产物时基。
    frameIntervalMs: Math.round(record.frameIntervalMs),
    segmentFrameLimit: record.segmentFrameLimit,
    segmentOverlapFrames: record.segmentOverlapFrames,
    includeMotionTrack: record.includeMotionTrack,
    cameraMotionJson: record.cameraMotion,
    invocationsJson: record.invocations,
    resultJson: record.result === null ? dbNull : record.result,
    errorJson: record.error === null ? dbNull : record.error,
    writebackJson: record.writeback === null ? dbNull : record.writeback,
    createdByUserId: record.createdByUserId,
    deadlineAt: new Date(record.deadlineAt),
    submittedAt: record.submittedAt === null ? null : new Date(record.submittedAt),
    completedAt: record.completedAt === null ? null : new Date(record.completedAt),
    cancelRequestedAt: record.cancelRequestedAt === null ? null : new Date(record.cancelRequestedAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function artifactData(record: DepthArtifactRecord): Row {
  return {
    id: record.id,
    jobId: record.jobId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    projectId: record.projectId,
    kind: record.kind,
    contentType: record.contentType,
    bytes: record.bytes,
    sha256: record.sha256,
    frameCount: record.frameCount,
    // 旧列仅存最接近的整毫秒，逐帧定位使用工作片时间轴或产物时基。
    frameIntervalMs: Math.round(record.frameIntervalMs),
    width: record.width,
    height: record.height,
    platformVersionId: record.platformVersionId,
    holderId: record.holderId,
    timeBaseNumerator: record.timeBaseNumerator,
    timeBaseDenominator: record.timeBaseDenominator,
    createdAt: new Date(record.createdAt),
  }
}

export function toArtifactRecord(row: Row): DepthArtifactRecord {
  return {
    id: rowText(row, 'id'),
    jobId: rowText(row, 'jobId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    projectId: rowText(row, 'projectId'),
    kind: 'depth_video',
    contentType: 'video/x-msvideo',
    bytes: rowNumber(row, 'bytes'),
    sha256: rowText(row, 'sha256'),
    frameCount: rowNumber(row, 'frameCount'),
    frameIntervalMs:
      row.timeBaseNumerator === 1 && row.timeBaseDenominator === 30
        ? 1000 / 30
        : rowNumber(row, 'frameIntervalMs'),
    width: rowNumber(row, 'width'),
    height: rowNumber(row, 'height'),
    platformVersionId: rowText(row, 'platformVersionId'),
    holderId: rowText(row, 'holderId'),
    timeBaseNumerator: rowNumber(row, 'timeBaseNumerator'),
    timeBaseDenominator: rowNumber(row, 'timeBaseDenominator'),
    createdAt: rowDate(row, 'createdAt'),
  }
}

export function toOutboxRecord(row: Row): DepthHoldOutboxRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: 'ic',
    platformVersionId: rowText(row, 'platformVersionId'),
    holderId: rowText(row, 'holderId'),
    operation: 'release',
    status: rowText(row, 'status') === 'done' ? 'done' : 'pending',
    attempts: rowNumber(row, 'attempts'),
    leaseOwner: rowOptionalText(row, 'leaseOwner') ?? null,
    leaseExpiresAt: rowOptionalDate(row, 'leaseExpiresAt') ?? null,
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
    completedAt: rowOptionalDate(row, 'completedAt') ?? null,
  }
}

export function toCanvasRecord(row: Row): DepthCanvasRecord {
  const version = rowNumber(row, 'version')
  return {
    id: rowText(row, 'id'),
    version,
    status: rowText(row, 'status'),
    document: row.document,
    updatedAt: rowDate(row, 'updatedAt'),
  }
}
