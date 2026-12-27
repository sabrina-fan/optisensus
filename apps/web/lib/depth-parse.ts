import { asRecord, text } from './remake-values.ts'
import {
  depthInterval,
  integer,
  nonEmpty,
  optionalBoolean,
  optionalString,
  parseCameraMotion,
  parseError,
  parseInvocations,
  parseResult,
  parseSource,
  parseStatus,
  parseTrigger,
  parseWriteback,
} from './depth-parse-fields.ts'
import type {
  DepthCameraMotion,
  DepthFailure,
  DepthJob,
  DepthJobError,
  DepthJobInvocation,
  DepthJobResult,
  DepthJobStatus,
  DepthResult,
  DepthSource,
  DepthTrigger,
  DepthWriteback,
} from './depth-types.ts'

export function invalidDepthResponse(status: number): { ok: false; error: DepthFailure } {
  return {
    ok: false,
    error: {
      status,
      code: 'DEPTH_RESPONSE_INVALID',
      message: '深度任务响应异常，请稍后重试',
    },
  }
}

type JobCore = {
  readonly id: string
  readonly trigger: DepthTrigger
  readonly status: DepthJobStatus
  readonly purpose: string
  readonly profileKey: string
  readonly projectId: string
  readonly source: DepthSource
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly segmentCount: number
}

type JobStrings = Pick<JobCore, 'id' | 'purpose' | 'profileKey' | 'projectId'>
type JobNumbers = Pick<JobCore, 'frameCount' | 'frameIntervalMs' | 'segmentCount'>

function jobStringsOf(record: Record<string, unknown>): JobStrings | undefined {
  const id = nonEmpty(record.id)
  const purpose = nonEmpty(record.purpose)
  const profileKey = nonEmpty(record.profileKey)
  const projectId = nonEmpty(record.projectId)
  if (!id || !purpose || !profileKey || !projectId) return undefined
  return { id, purpose, profileKey, projectId }
}

function jobNumbersOf(record: Record<string, unknown>): JobNumbers | undefined {
  const frameCount = integer(record.frameCount, 1, 5400)
  const frameIntervalMs = depthInterval(record.frameIntervalMs)
  const segmentCount = integer(record.segmentCount, 1, 1000)
  if (frameCount === undefined || frameIntervalMs === undefined || segmentCount === undefined) {
    return undefined
  }
  return { frameCount, frameIntervalMs, segmentCount }
}

function parseJobCore(record: Record<string, unknown>): JobCore | undefined {
  const strings = jobStringsOf(record)
  const numbers = jobNumbersOf(record)
  const trigger = parseTrigger(record.trigger)
  const status = parseStatus(record.status)
  const source = parseSource(record.source)
  if (!strings || !numbers || !trigger || !status || !source) return undefined
  return { ...strings, ...numbers, trigger, status, source }
}

type JobOptionalFields = {
  readonly canvasId: string | null
  readonly sourceNodeId: string | null
  readonly canvasBaseVersion: number | null
  readonly referenceId: string | null
  readonly segmentFrameLimit: number
  readonly segmentOverlapFrames: number
  readonly includeMotionTrack: boolean
  readonly parameters: Record<string, unknown>
  readonly cameraMotion: DepthCameraMotion[]
  readonly invocations: DepthJobInvocation[]
  readonly result: DepthJobResult | null
  readonly error: DepthJobError | null
  readonly writeback: DepthWriteback | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly deadlineAt: string
  readonly submittedAt: string | null
  readonly completedAt: string | null
  readonly cancelRequestedAt: string | null
  readonly videoAvailable: boolean
}

type JobTargetFields = Pick<
  JobOptionalFields,
  | 'canvasId'
  | 'sourceNodeId'
  | 'canvasBaseVersion'
  | 'referenceId'
  | 'segmentFrameLimit'
  | 'segmentOverlapFrames'
  | 'includeMotionTrack'
  | 'parameters'
  | 'cameraMotion'
  | 'invocations'
>
type JobTargetIds = Pick<JobTargetFields, 'canvasId' | 'sourceNodeId' | 'canvasBaseVersion' | 'referenceId'>
type JobTargetParams = Pick<
  JobTargetFields,
  | 'segmentFrameLimit'
  | 'segmentOverlapFrames'
  | 'includeMotionTrack'
  | 'parameters'
  | 'cameraMotion'
  | 'invocations'
>

function parseTargetIds(record: Record<string, unknown>): JobTargetIds | undefined {
  const canvasId = optionalString(record, 'canvasId')
  const sourceNodeId = optionalString(record, 'sourceNodeId')
  const referenceId = optionalString(record, 'referenceId')
  const canvasBaseVersion =
    record.canvasBaseVersion === null ? null : integer(record.canvasBaseVersion, 1, 1_000_000)
  if (canvasId === undefined || sourceNodeId === undefined || referenceId === undefined) return undefined
  if (canvasBaseVersion === undefined) return undefined
  return { canvasId, sourceNodeId, canvasBaseVersion, referenceId }
}

function parseTargetParams(record: Record<string, unknown>): JobTargetParams | undefined {
  const segmentFrameLimit = integer(record.segmentFrameLimit, 2, 1000)
  const segmentOverlapFrames = integer(record.segmentOverlapFrames, 0, 64)
  const includeMotionTrack = optionalBoolean(record, 'includeMotionTrack')
  const parameters = asRecord(record.parameters)
  const cameraMotion = parseCameraMotion(record.cameraMotion)
  const invocations = parseInvocations(record.invocations)
  if (segmentFrameLimit === undefined || segmentOverlapFrames === undefined) return undefined
  if (includeMotionTrack === undefined || !parameters || !cameraMotion || !invocations) return undefined
  return {
    segmentFrameLimit,
    segmentOverlapFrames,
    includeMotionTrack,
    parameters,
    cameraMotion,
    invocations,
  }
}

function parseJobTargets(record: Record<string, unknown>): JobTargetFields | undefined {
  const ids = parseTargetIds(record)
  const params = parseTargetParams(record)
  if (!ids || !params) return undefined
  return { ...ids, ...params }
}

type JobTimeFields = Pick<
  JobOptionalFields,
  | 'createdAt'
  | 'updatedAt'
  | 'deadlineAt'
  | 'submittedAt'
  | 'completedAt'
  | 'cancelRequestedAt'
  | 'videoAvailable'
>

function parseJobTimes(record: Record<string, unknown>): JobTimeFields | undefined {
  const createdAt = nonEmpty(record.createdAt)
  const updatedAt = nonEmpty(record.updatedAt)
  const deadlineAt = nonEmpty(record.deadlineAt)
  const submittedAt = optionalString(record, 'submittedAt')
  const completedAt = optionalString(record, 'completedAt')
  const cancelRequestedAt = optionalString(record, 'cancelRequestedAt')
  const videoAvailable = optionalBoolean(record, 'videoAvailable')
  if (!createdAt || !updatedAt || !deadlineAt || videoAvailable === undefined) return undefined
  if (submittedAt === undefined || completedAt === undefined || cancelRequestedAt === undefined)
    return undefined
  return {
    createdAt,
    updatedAt,
    deadlineAt,
    submittedAt,
    completedAt,
    cancelRequestedAt,
    videoAvailable,
  }
}

type JobOutcomeFields = Pick<JobOptionalFields, 'result' | 'error' | 'writeback'>

function parseNonSuccessOutcome(
  record: Record<string, unknown>,
  core: JobCore,
  error: DepthJobError | null,
  writeback: DepthWriteback | null,
  videoAvailable: boolean,
): JobOutcomeFields | undefined {
  if (record.result !== null || videoAvailable || writeback !== null) return undefined
  if (core.status === 'pending' ? error !== null : error === null) return undefined
  return { result: null, error, writeback: null }
}

function parseSuccessOutcome(
  record: Record<string, unknown>,
  core: JobCore,
  error: DepthJobError | null,
  writeback: DepthWriteback | null,
  videoAvailable: boolean,
): JobOutcomeFields | undefined {
  if (error !== null || !videoAvailable || writeback === null) return undefined
  const result = parseResult(record.result, core.frameCount, core.frameIntervalMs)
  return result ? { result, error: null, writeback } : undefined
}

function parseJobOutcome(
  record: Record<string, unknown>,
  core: JobCore,
  videoAvailable: boolean,
): JobOutcomeFields | undefined {
  const error = parseError(record.error)
  const writeback = parseWriteback(record.writeback)
  if (error === undefined || writeback === undefined) return undefined
  if (core.status !== 'succeeded') {
    return parseNonSuccessOutcome(record, core, error, writeback, videoAvailable)
  }
  return parseSuccessOutcome(record, core, error, writeback, videoAvailable)
}

function parseJobOptional(record: Record<string, unknown>, core: JobCore): JobOptionalFields | undefined {
  const targets = parseJobTargets(record)
  const times = parseJobTimes(record)
  if (!targets || !times) return undefined
  const outcome = parseJobOutcome(record, core, times.videoAvailable)
  if (!outcome) return undefined
  return { ...targets, ...times, ...outcome }
}

function parseDepthJob(value: unknown): DepthJob | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const core = parseJobCore(record)
  if (!core) return undefined
  const optional = parseJobOptional(record, core)
  if (!optional) return undefined
  return { ...core, ...optional }
}

export function parseDepthJobReply(payload: Record<string, unknown>, status: number): DepthResult<DepthJob> {
  if (payload.status !== 'ok') return invalidDepthResponse(status)
  const job = parseDepthJob(payload.job)
  return job ? { ok: true, status, value: job } : invalidDepthResponse(status)
}

export function parseDepthJobsReply(
  payload: Record<string, unknown>,
  status: number,
): DepthResult<DepthJob[]> {
  if (payload.status !== 'ok' || !Array.isArray(payload.jobs)) return invalidDepthResponse(status)
  const jobs: DepthJob[] = []
  for (const item of payload.jobs) {
    const job = parseDepthJob(item)
    if (!job) return invalidDepthResponse(status)
    jobs.push(job)
  }
  return { ok: true, status, value: jobs }
}

export function parseDepthError(value: unknown, status: number): DepthFailure {
  const record = asRecord(value)
  const code = nonEmpty(record?.code) ?? 'DEPTH_REQUEST_FAILED'
  const message = nonEmpty(record?.message) ?? '深度请求失败，请稍后重试'
  const reason = text(record?.reason)
  return {
    status,
    code,
    message,
    ...(reason === undefined || reason.length === 0 ? {} : { reason }),
  }
}
