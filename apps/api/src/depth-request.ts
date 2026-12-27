import { parseExpectedModel, type ModelInvocationInput } from './mp-005-contract.ts'
import { videoCalibration } from './depth-calibration.ts'
import { createHash } from 'node:crypto'
import { DEPTH_LIMITS, type DepthCameraKey, type DepthTrigger } from './depth/types.ts'
import { depthFail } from './depth/errors.ts'

const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const RESERVED_PARAMETERS = new Set(['depthRangeStartFrame', 'depthRangeEndFrame'])

type BaseRequest = {
  readonly idempotencyKey: string
  readonly profileKey: string
  readonly expectedModel?: NonNullable<ModelInvocationInput['expectedModel']>
  readonly assetId: string
  readonly versionId: string
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly parameters: Record<string, unknown>
  readonly includeMotionTrack: true
  readonly segmentFrameLimit: number
  readonly segmentOverlapFrames: number
  readonly cameraMotion: readonly DepthCameraKey[]
}

type CanvasDepthRequest = BaseRequest & {
  readonly trigger: 'canvas'
  readonly canvasId: string
  readonly sourceNodeId: string
  readonly expectedVersion: number
}

type RemakeDepthRequest = BaseRequest & {
  readonly trigger: 'remake'
  readonly referenceId: string
}

export type DepthSubmitRequest = CanvasDepthRequest | RemakeDepthRequest

export type ParsedDepthSubmit = {
  readonly request: DepthSubmitRequest
  readonly requestHash: string
  readonly requestJson: Record<string, unknown>
}

const BASE_KEYS = [
  'trigger',
  'idempotencyKey',
  'profileKey',
  'expectedModel',
  'assetId',
  'versionId',
  'frameCount',
  'frameIntervalMs',
  'parameters',
  'includeMotionTrack',
  'segmentFrameLimit',
  'segmentOverlapFrames',
  'cameraMotion',
] as const
const CANVAS_KEYS = ['canvasId', 'sourceNodeId', 'expectedVersion'] as const
const REMAKE_KEYS = ['referenceId'] as const

function invalid(message: string): never {
  return depthFail('INVALID_DEPTH_REQUEST', message, 400)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function allowedKeys(trigger: DepthTrigger): readonly string[] {
  return trigger === 'canvas' ? [...BASE_KEYS, ...CANVAS_KEYS] : [...BASE_KEYS, ...REMAKE_KEYS]
}

function identifier(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) invalid(`${label} 格式无效`)
  return value
}

function boundedInt(value: unknown, label: string, min: number, max: number, fallback?: number): number {
  if (value === undefined && fallback !== undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    return invalid(`${label} 必须是 ${min} 到 ${max} 之间的整数`)
  }
  return value
}

function validJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 32) return false
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => validJsonValue(item, depth + 1))
  if (!isRecord(value)) return false
  return Object.values(value).every((item) => validJsonValue(item, depth + 1))
}

function parseParameters(value: unknown, frameCount: number): Record<string, unknown> {
  if (value === undefined) return {}
  if (!isRecord(value) || !validJsonValue(value)) invalid('parameters 必须是合法 JSON 对象')
  if (Object.keys(value).some((key) => RESERVED_PARAMETERS.has(key))) {
    return depthFail('DEPTH_PARAMETERS_RESERVED', 'parameters 不能包含深度分段保留字段', 400)
  }
  videoCalibration(value, frameCount)
  return { ...value }
}

function hasCameraKeyShape(value: Record<string, unknown>): boolean {
  return Object.keys(value).length === 3 && ['frame', 'dx', 'dy'].every((key) => Object.hasOwn(value, key))
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function cameraFrameOf(value: unknown, frameCount: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= frameCount) {
    return invalid('cameraMotion.frame 超出源帧范围')
  }
  return value
}

function cameraCoordinate(value: unknown, label: string): number {
  if (!finiteNumber(value)) return invalid(`cameraMotion.${label} 必须是有限数字`)
  return value
}

function parseCameraKey(value: unknown, frameCount: number): DepthCameraKey {
  if (!isRecord(value)) return invalid('cameraMotion 项必须是对象')
  if (!hasCameraKeyShape(value)) return invalid('cameraMotion 项必须且只能包含 frame、dx、dy')
  return {
    frame: cameraFrameOf(value.frame, frameCount),
    dx: cameraCoordinate(value.dx, 'dx'),
    dy: cameraCoordinate(value.dy, 'dy'),
  }
}

function parseCameraMotion(value: unknown, frameCount: number): DepthCameraKey[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) return invalid('cameraMotion 必须是数组')
  if (value.length > DEPTH_LIMITS.maxCameraKeys) {
    return invalid(`cameraMotion 最多 ${DEPTH_LIMITS.maxCameraKeys} 个关键帧`)
  }
  const keys = value.map((item) => parseCameraKey(item, frameCount))
  for (let index = 1; index < keys.length; index += 1) {
    const previous = keys[index - 1] as DepthCameraKey
    const current = keys[index] as DepthCameraKey
    if (current.frame <= previous.frame) invalid('cameraMotion 帧号必须严格递增')
  }
  return keys
}

function triggerOf(body: Record<string, unknown>): DepthTrigger {
  const trigger = body.trigger
  if (trigger !== 'canvas' && trigger !== 'remake') invalid('trigger 必须是 canvas 或 remake')
  return trigger
}

function assertExactKeys(body: Record<string, unknown>, trigger: DepthTrigger): void {
  const keys = Object.keys(body)
  const allowed = allowedKeys(trigger)
  if (keys.some((key) => !allowed.includes(key))) invalid('请求包含未知或不适用的字段')
  for (const key of [...BASE_KEYS, ...(trigger === 'canvas' ? CANVAS_KEYS : REMAKE_KEYS)]) {
    if (
      !Object.hasOwn(body, key) &&
      ![
        'parameters',
        'expectedModel',
        'includeMotionTrack',
        'segmentFrameLimit',
        'segmentOverlapFrames',
        'cameraMotion',
      ].includes(key)
    ) {
      invalid(`缺少字段 ${key}`)
    }
  }
}

function parseBase(body: Record<string, unknown>): BaseRequest {
  const frameCount = boundedInt(body.frameCount, 'frameCount', 1, DEPTH_LIMITS.maxFrames)
  const frameIntervalMs = boundedInt(
    body.frameIntervalMs,
    'frameIntervalMs',
    1,
    DEPTH_LIMITS.maxFrameIntervalMs,
  )
  const segmentFrameLimit = boundedInt(
    body.segmentFrameLimit,
    'segmentFrameLimit',
    DEPTH_LIMITS.minSegmentFrames,
    DEPTH_LIMITS.maxSegmentFrames,
    DEPTH_LIMITS.maxSegmentFrames,
  )
  const maxOverlap = Math.min(DEPTH_LIMITS.maxSegmentOverlapFrames, segmentFrameLimit - 1)
  const segmentOverlapFrames = boundedInt(body.segmentOverlapFrames, 'segmentOverlapFrames', 0, maxOverlap, 0)
  if (body.includeMotionTrack !== undefined && typeof body.includeMotionTrack !== 'boolean') {
    invalid('includeMotionTrack 必须是布尔值')
  }
  if (body.includeMotionTrack === false) {
    return depthFail('DEPTH_TRACK_REQUIRED', '深度任务必须生成完整轨迹，不能关闭运动轨迹', 400)
  }
  const parameters = parseParameters(body.parameters, frameCount)
  const expectedModel = parseExpectedModel(body.expectedModel)
  if (Object.hasOwn(body, 'expectedModel') && (!expectedModel || !Object.hasOwn(parameters, 'videoDepth')))
    invalid('expectedModel 必须是逐帧深度校准时确认的模型和版本')
  return {
    ...(expectedModel && { expectedModel }),
    idempotencyKey: identifier(body.idempotencyKey, 'idempotencyKey'),
    profileKey: identifier(body.profileKey, 'profileKey'),
    assetId: identifier(body.assetId, 'assetId'),
    versionId: identifier(body.versionId, 'versionId'),
    frameCount,
    frameIntervalMs,
    parameters,
    includeMotionTrack: true,
    segmentFrameLimit,
    segmentOverlapFrames,
    cameraMotion: parseCameraMotion(
      body.cameraMotion,
      Object.hasOwn(parameters, 'videoDepth') ? DEPTH_LIMITS.maxFrames : frameCount,
    ),
  }
}

type CanvasTargetFields = Pick<
  CanvasDepthRequest,
  'trigger' | 'canvasId' | 'sourceNodeId' | 'expectedVersion'
>
type RemakeTargetFields = Pick<RemakeDepthRequest, 'trigger' | 'referenceId'>

function canvasFields(body: Record<string, unknown>): CanvasTargetFields {
  if (
    typeof body.expectedVersion !== 'number' ||
    !Number.isSafeInteger(body.expectedVersion) ||
    body.expectedVersion < 1
  ) {
    return invalid('expectedVersion 必须是正整数')
  }
  return {
    trigger: 'canvas',
    canvasId: identifier(body.canvasId, 'canvasId'),
    sourceNodeId: identifier(body.sourceNodeId, 'sourceNodeId'),
    expectedVersion: body.expectedVersion,
  }
}

function remakeFields(body: Record<string, unknown>): RemakeTargetFields {
  return { trigger: 'remake', referenceId: identifier(body.referenceId, 'referenceId') }
}

function buildRequest(body: Record<string, unknown>, trigger: DepthTrigger): DepthSubmitRequest {
  const base = parseBase(body)
  if (trigger === 'canvas') return { ...base, ...canvasFields(body) }
  return { ...base, ...remakeFields(body) }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isRecord(value)) {
    const keys = Object.keys(value).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function requestJson(request: DepthSubmitRequest): Record<string, unknown> {
  return {
    trigger: request.trigger,
    idempotencyKey: request.idempotencyKey,
    profileKey: request.profileKey,
    ...(request.expectedModel && { expectedModel: request.expectedModel }),
    parameters: request.parameters,
    assetId: request.assetId,
    versionId: request.versionId,
    frameCount: request.frameCount,
    frameIntervalMs: request.frameIntervalMs,
    includeMotionTrack: request.includeMotionTrack,
    segmentFrameLimit: request.segmentFrameLimit,
    segmentOverlapFrames: request.segmentOverlapFrames,
    cameraMotion: request.cameraMotion,
    ...(request.trigger === 'canvas'
      ? {
          canvasId: request.canvasId,
          sourceNodeId: request.sourceNodeId,
          expectedVersion: request.expectedVersion,
        }
      : { referenceId: request.referenceId }),
  }
}

export function parseDepthSubmitBody(body: unknown): ParsedDepthSubmit {
  if (!isRecord(body)) return invalid('请求正文必须是对象')
  const trigger = triggerOf(body)
  assertExactKeys(body, trigger)
  const request = buildRequest(body, trigger)
  const normalized = requestJson(request)
  const requestHash = createHash('sha256').update(canonical(normalized), 'utf8').digest('hex')
  return { request, requestHash, requestJson: normalized }
}
