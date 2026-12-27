import type {
  CanvasDepthSubmit,
  DepthJob,
  DepthSubmitInput,
  RemakeDepthSubmit,
} from '../../lib/depth-types.ts'

type DepthStatusState = 'idle' | 'loading' | 'pending' | 'success' | 'error' | 'cancelled' | 'timed_out'

export type DepthStatusLine = {
  state: DepthStatusState
  message: string
  code?: string
  jobId?: string
}

export const IDLE_DEPTH_STATUS: DepthStatusLine = { state: 'idle', message: '' }

export const DEPTH_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: '等待中',
  succeeded: '成功',
  failed: '失败',
  cancelled: '已取消',
  timed_out: '已超时',
}

export type DepthFormDraft = {
  expectedModel?: NonNullable<CanvasDepthSubmit['expectedModel']>
  profileKey: string
  frameCount: string
  frameIntervalMs: string
  segmentFrameLimit: string
  segmentOverlapFrames: string
  parameters: string
  cameraMotion: string
  idempotencyKey: string
}

export type CanvasDepthTarget =
  | {
      readonly trigger: 'canvas'
      readonly canvasId: string
      readonly expectedVersion: number
      readonly sources: readonly DepthSourceOption[]
    }
  | {
      readonly trigger: 'remake'
      readonly referenceId: string
      readonly sourceLabel: string
      readonly assetId: string
      readonly versionId: string
    }

export type DepthSourceOption = {
  readonly nodeId: string
  readonly title: string
  readonly assetId: string
  readonly versionId: string
}

export type ResolvedDepthTarget =
  | {
      readonly trigger: 'canvas'
      readonly canvasId: string
      readonly sourceNodeId: string
      readonly expectedVersion: number
      readonly assetId: string
      readonly versionId: string
    }
  | {
      readonly trigger: 'remake'
      readonly referenceId: string
      readonly assetId: string
      readonly versionId: string
    }

type DepthFailureResult = { ok: false; code: string; message: string }

export type DepthDraftResult = { ok: true; value: DepthSubmitInput } | DepthFailureResult

const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const RESERVED_PARAMETERS = new Set(['depthRangeStartFrame', 'depthRangeEndFrame'])

export function hasCompleteTrajectory(job: DepthJob): boolean {
  if (job.status !== 'succeeded' || job.result === null) return false
  const trajectory = job.result.trajectory
  return (
    job.result.frameCount === job.frameCount &&
    trajectory.sourceFrameCount === job.result.frameCount &&
    (trajectory.algorithm === 'depth-lk-v1' ||
      (trajectory.trackedFrames === job.result.frameCount && trajectory.keys.length > 0))
  )
}

export function writebackStatusOf(job: DepthJob): string {
  if (job.trigger === 'remake') return 'not_applicable'
  if (job.status === 'pending') return 'pending'
  if (job.writeback && typeof job.writeback === 'object' && 'status' in job.writeback) {
    const status = (job.writeback as { status?: unknown }).status
    return typeof status === 'string' ? status : 'invalid'
  }
  return job.status === 'succeeded' ? 'invalid' : 'none'
}

function scalarText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '?'
}

export function writebackTextOf(job: DepthJob): string {
  if (job.trigger === 'remake') return '复刻入口不回写画布（参考片来源）'
  if (job.status === 'pending') {
    return job.cancelRequestedAt === null ? '等待完成后回写画布' : '取消处理中，不会回写画布'
  }
  if (job.status !== 'succeeded') return '未回写画布'
  const writeback = job.writeback
  if (
    writeback &&
    typeof writeback === 'object' &&
    (writeback as { status?: unknown }).status === 'written'
  ) {
    const written = writeback as { canvasId?: unknown; previousVersion?: unknown; canvasVersion?: unknown }
    return `已原子回写画布 ${scalarText(written.canvasId)}：v${scalarText(written.previousVersion)} → v${scalarText(written.canvasVersion)}`
  }
  return '回写状态异常'
}

type JobFailureInfo = { code: string; message: string }

function failureInfoOf(job: DepthJob): JobFailureInfo {
  const error = job.error
  if (error === null) return { code: `DEPTH_JOB_${job.status.toUpperCase()}`, message: '' }
  return { code: error.code, message: error.message }
}

function withDetail(base: string, detail: string): string {
  return detail.length > 0 ? `${base}：${detail}` : base
}

function succeededStatusOf(job: DepthJob, prefix: string): DepthStatusLine {
  if (!hasCompleteTrajectory(job)) {
    return {
      state: 'error',
      code: 'DEPTH_TRAJECTORY_INCOMPLETE',
      jobId: job.id,
      message: `${prefix}深度轨迹不完整，不得视为成功，未回写画布`,
    }
  }
  const tracked = job.result ? job.result.trajectory.trackedFrames : 0
  return {
    state: 'success',
    jobId: job.id,
    message:
      job.result?.trajectory.algorithm === 'depth-lk-v1'
        ? `${prefix}30 fps 深度视频已生成，跟踪 ${tracked} 帧，${writebackTextOf(job)}`
        : `${prefix}深度任务成功：完整轨迹 ${tracked}/${job.frameCount} 帧；${writebackTextOf(job)}`,
  }
}

function pendingStatusOf(job: DepthJob, prefix: string): DepthStatusLine {
  return {
    state: 'pending',
    jobId: job.id,
    message: `${prefix}深度任务已提交，等待协调确认（尚无完整轨迹与回写）`,
  }
}

function cancelledStatusOf(job: DepthJob, prefix: string, failure: JobFailureInfo): DepthStatusLine {
  return {
    state: 'cancelled',
    code: failure.code,
    jobId: job.id,
    message: withDetail(`${prefix}深度任务已取消，未回写画布`, failure.message),
  }
}

function timedOutStatusOf(job: DepthJob, prefix: string, failure: JobFailureInfo): DepthStatusLine {
  return {
    state: 'timed_out',
    code: failure.code,
    jobId: job.id,
    message: withDetail(`${prefix}深度任务超时，未回写画布`, failure.message),
  }
}

function failedStatusOf(job: DepthJob, prefix: string, failure: JobFailureInfo): DepthStatusLine {
  const detail = failure.message || '未生成完整轨迹与回写'
  return {
    state: 'error',
    code: failure.code,
    jobId: job.id,
    message: `${prefix}深度任务失败：${detail}（${failure.code}）`,
  }
}

export function statusOfJob(job: DepthJob, prefix = ''): DepthStatusLine {
  if (job.status === 'succeeded') return succeededStatusOf(job, prefix)
  if (job.status === 'pending') return pendingStatusOf(job, prefix)
  const failure = failureInfoOf(job)
  if (job.status === 'cancelled') return cancelledStatusOf(job, prefix, failure)
  if (job.status === 'timed_out') return timedOutStatusOf(job, prefix, failure)
  return failedStatusOf(job, prefix, failure)
}

export function defaultDraft(trigger: 'canvas' | 'remake', frameCount: number): DepthFormDraft {
  return {
    profileKey: 'depth-track',
    frameCount: String(trigger === 'remake' ? 5 : frameCount),
    frameIntervalMs: '100',
    segmentFrameLimit: '1000',
    segmentOverlapFrames: '0',
    parameters: '{}',
    cameraMotion: '',
    idempotencyKey: '',
  }
}

function failure(code: string, message: string): DepthFailureResult {
  return { ok: false, code, message }
}

function integerField(raw: string, label: string, min: number, max: number): number | DepthFailureResult {
  const trimmed = raw.trim()
  if (!/^\d+$/u.test(trimmed)) return failure('DEPTH_REQUEST_INVALID', `${label}必须是整数`)
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    return failure('DEPTH_REQUEST_INVALID', `${label}必须在 ${min} 到 ${max} 之间`)
  }
  return value
}

function parseParameters(raw: string): Record<string, unknown> | DepthFailureResult {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return failure('DEPTH_REQUEST_INVALID', 'parameters 必须是合法 JSON 对象')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return failure('DEPTH_REQUEST_INVALID', 'parameters 必须是合法 JSON 对象')
  }
  if (Object.keys(parsed).some((key) => RESERVED_PARAMETERS.has(key))) {
    return failure('DEPTH_PARAMETERS_RESERVED', 'parameters 不能包含深度分段保留字段')
  }
  return parsed as Record<string, unknown>
}

type CameraKey = NonNullable<CanvasDepthSubmit['cameraMotion']>[number]

function parseCameraArray(raw: string): unknown[] | DepthFailureResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return failure('DEPTH_REQUEST_INVALID', 'cameraMotion 必须是合法 JSON 数组')
  }
  if (!Array.isArray(parsed)) {
    return failure('DEPTH_REQUEST_INVALID', 'cameraMotion 必须是合法 JSON 数组')
  }
  return parsed
}

function hasCameraShape(record: Record<string, unknown>): boolean {
  return Object.keys(record).length === 3 && ['frame', 'dx', 'dy'].every((key) => Object.hasOwn(record, key))
}

function validCameraFrame(frame: unknown, frameCount: number, previous: number): boolean {
  if (typeof frame !== 'number' || !Number.isSafeInteger(frame)) return false
  return frame >= 0 && frame < frameCount && frame > previous
}

function isFiniteNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function cameraKeyOf(item: unknown, frameCount: number, previous: number): CameraKey | DepthFailureResult {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    return failure('DEPTH_REQUEST_INVALID', 'cameraMotion 项必须包含 frame、dx、dy')
  }
  const record = item as Record<string, unknown>
  if (!hasCameraShape(record)) {
    return failure('DEPTH_REQUEST_INVALID', 'cameraMotion 项必须且只能包含 frame、dx、dy')
  }
  const frame = record.frame
  if (!validCameraFrame(frame, frameCount, previous)) {
    return failure('DEPTH_REQUEST_INVALID', 'cameraMotion 帧号必须在源帧范围内且严格递增')
  }
  const dx = record.dx
  const dy = record.dy
  if (!isFiniteNumber(dx) || !isFiniteNumber(dy)) {
    return failure('DEPTH_REQUEST_INVALID', 'cameraMotion 的 dx、dy 必须是有限数字')
  }
  return { frame: frame as number, dx: dx as number, dy: dy as number }
}

function parseCameraMotion(
  raw: string,
  frameCount: number,
): CanvasDepthSubmit['cameraMotion'] | undefined | DepthFailureResult {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  const parsed = parseCameraArray(trimmed)
  if (isFailure(parsed)) return parsed
  const keys: CameraKey[] = []
  let previous = -1
  for (const item of parsed) {
    const key = cameraKeyOf(item, frameCount, previous)
    if (isFailure(key)) return key
    previous = key.frame
    keys.push(key)
  }
  return keys
}

function draftIdempotencyKey(raw: string, trigger: string): string | DepthFailureResult {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return `depth-${trigger}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  }
  if (!ID_PATTERN.test(trimmed)) {
    return failure('DEPTH_REQUEST_INVALID', 'idempotencyKey 格式无效')
  }
  return trimmed
}

function isFailure(value: unknown): value is DepthFailureResult {
  return (
    typeof value === 'object' && value !== null && 'ok' in value && (value as { ok: unknown }).ok === false
  )
}

function parseNumericDraft(draft: DepthFormDraft):
  | {
      frameCount: number
      frameIntervalMs: number
      segmentFrameLimit: number
      segmentOverlapFrames: number
    }
  | DepthFailureResult {
  const frameCount = integerField(draft.frameCount, 'frameCount', 1, 5400)
  if (isFailure(frameCount)) return frameCount
  const frameIntervalMs = integerField(draft.frameIntervalMs, 'frameIntervalMs', 1, 60_000)
  if (isFailure(frameIntervalMs)) return frameIntervalMs
  const segmentFrameLimit = integerField(draft.segmentFrameLimit, 'segmentFrameLimit', 2, 1000)
  if (isFailure(segmentFrameLimit)) return segmentFrameLimit
  const maxOverlap = Math.min(64, segmentFrameLimit - 1)
  const segmentOverlapFrames = integerField(draft.segmentOverlapFrames, 'segmentOverlapFrames', 0, maxOverlap)
  if (isFailure(segmentOverlapFrames)) return segmentOverlapFrames
  return { frameCount, frameIntervalMs, segmentFrameLimit, segmentOverlapFrames }
}

export function buildDepthSubmitInput(draft: DepthFormDraft, target: ResolvedDepthTarget): DepthDraftResult {
  const profileKey = draft.profileKey.trim()
  if (!ID_PATTERN.test(profileKey)) {
    return failure('DEPTH_REQUEST_INVALID', 'profileKey 格式无效')
  }
  const numeric = parseNumericDraft(draft)
  if (isFailure(numeric)) return numeric
  const parameters = parseParameters(draft.parameters)
  if (isFailure(parameters)) return parameters
  const cameraMotion = parseCameraMotion(
    draft.cameraMotion,
    Object.hasOwn(parameters, 'videoDepth') ? 5400 : numeric.frameCount,
  )
  if (isFailure(cameraMotion)) return cameraMotion
  const idempotencyKey = draftIdempotencyKey(draft.idempotencyKey, target.trigger)
  if (isFailure(idempotencyKey)) return idempotencyKey
  const base = {
    idempotencyKey,
    profileKey,
    ...(draft.expectedModel && { expectedModel: draft.expectedModel }),
    assetId: target.assetId,
    versionId: target.versionId,
    frameCount: numeric.frameCount,
    frameIntervalMs: numeric.frameIntervalMs,
    parameters,
    includeMotionTrack: true as const,
    segmentFrameLimit: numeric.segmentFrameLimit,
    segmentOverlapFrames: numeric.segmentOverlapFrames,
    ...(cameraMotion === undefined ? {} : { cameraMotion }),
  }
  if (target.trigger === 'canvas') {
    const input: CanvasDepthSubmit = {
      ...base,
      trigger: 'canvas',
      canvasId: target.canvasId,
      sourceNodeId: target.sourceNodeId,
      expectedVersion: target.expectedVersion,
    }
    return { ok: true, value: input }
  }
  const input: RemakeDepthSubmit = {
    ...base,
    trigger: 'remake',
    referenceId: target.referenceId,
  }
  return { ok: true, value: input }
}
