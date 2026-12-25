import type { AccessResult } from './access-policy.js'
import type { ProbeResultV3 } from './mp-003-contract.js'
import { remakeDurationSeconds } from './remake-domain.js'
import type { RemakeFrameRecord, RemakeReferenceRecord, RemakeScope } from './remake-store.js'

export type TaskSnapshot = {
  readonly status: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly output: unknown
}

const TASK_STATUS_PATTERN = /^[a-z_]{1,32}$/u

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function taskStatusMatches(status: number, expectedStatus: number): boolean {
  if (status === expectedStatus) return true
  return expectedStatus === 201 && status === 200
}

function taskRecordOf(response: AccessResult): Record<string, unknown> {
  const body = response.body
  if (!isRecord(body) || body.status !== 'ok' || !isRecord(body.task)) {
    throw new Error('取帧任务响应缺少 task')
  }
  return body.task
}

function taskStatusOf(task: Record<string, unknown>): string {
  const status = task.status
  if (typeof status !== 'string' || !TASK_STATUS_PATTERN.test(status)) {
    throw new Error('取帧任务状态无效')
  }
  return status
}

function optionalTaskText(task: Record<string, unknown>, field: string, message: string): string | null {
  const value = task[field]
  if (value !== null && value !== undefined && typeof value !== 'string') throw new Error(message)
  return typeof value === 'string' ? value : null
}

export function taskSnapshotOf(response: AccessResult, expectedStatus: number): TaskSnapshot {
  if (!taskStatusMatches(response.status, expectedStatus)) {
    throw new Error(`取帧任务响应状态异常: ${response.status}`)
  }
  const task = taskRecordOf(response)
  return {
    status: taskStatusOf(task),
    executionId: optionalTaskText(task, 'executionId', '取帧任务执行编号无效'),
    usageId: optionalTaskText(task, 'usageId', '取帧任务计量编号无效'),
    output: task.output ?? null,
  }
}

function probeView(probe: ProbeResultV3): Record<string, unknown> {
  return {
    assetVersionId: probe.assetVersionId,
    sourceObjectVersion: probe.sourceObjectVersion,
    width: probe.width,
    height: probe.height,
    codedWidth: probe.codedWidth,
    codedHeight: probe.codedHeight,
    rotation: probe.rotation,
    firstPts: probe.firstPts,
    durationPts: probe.durationPts,
    timeBaseNumerator: probe.timeBaseNumerator,
    timeBaseDenominator: probe.timeBaseDenominator,
    frameRateNumerator: probe.frameRateNumerator,
    frameRateDenominator: probe.frameRateDenominator,
    endConfirmed: probe.endConfirmed,
    ...(probe.endReason === undefined ? {} : { endReason: probe.endReason }),
    hasAudio: probe.hasAudio,
    videoCodec: probe.videoCodec,
    ...(probe.audioCodec === undefined ? {} : { audioCodec: probe.audioCodec }),
    formatName: probe.formatName,
  }
}

export function referenceView(reference: RemakeReferenceRecord): Record<string, unknown> {
  return {
    id: reference.id,
    assetId: reference.assetId,
    sourceVersionId: reference.sourceVersionId,
    sourceObjectVersion: reference.sourceObjectVersion,
    sha256: reference.sha256,
    byteSize: reference.byteSize,
    contentType: reference.contentType,
    fileName: reference.fileName,
    durationSeconds: remakeDurationSeconds(reference.probe) ?? null,
    probe: probeView(reference.probe),
    createdAt: reference.createdAt,
  }
}

function timingViewOf(value: unknown): {
  pointSeconds: string | null
  durationSeconds: string | null
  selection: unknown
} {
  if (!isRecord(value)) return { pointSeconds: null, durationSeconds: null, selection: null }
  return {
    pointSeconds: typeof value.pointSeconds === 'string' ? value.pointSeconds : null,
    durationSeconds: typeof value.durationSeconds === 'string' ? value.durationSeconds : null,
    selection: value.selection ?? null,
  }
}

export function frameView(frame: RemakeFrameRecord): Record<string, unknown> {
  const timing = timingViewOf(frame.selectionJson)
  return {
    id: frame.id,
    referenceId: frame.referenceId,
    requestKey: frame.requestKey,
    status: frame.status,
    requestedSeconds: frame.requestedTime,
    pointSeconds: timing.pointSeconds,
    durationSeconds: timing.durationSeconds,
    selection: timing.selection,
    taskId: frame.taskId,
    intentKey: frame.intentKey,
    taskStatus: frame.taskStatus,
    executionId: frame.executionId,
    usageId: frame.usageId,
    error: frame.errorJson,
    basis: frame.resultJson,
    createdAt: frame.createdAt,
    updatedAt: frame.updatedAt,
    verifiedAt: frame.verifiedAt,
  }
}

export type RemakeScopeContext = {
  readonly workspace: { readonly id: string }
  readonly entitlement: { readonly ownerNamespace: string }
  readonly project: { readonly id: string }
}

export function scopeOf(context: RemakeScopeContext): RemakeScope {
  return {
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    projectId: context.project.id,
    workbench: 'ic',
  }
}
