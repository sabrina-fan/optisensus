import { isIdentifier } from './access-policy.js'
import { parseFrameAttachments, type FrameAttachmentEvidence } from './frame-attachments.js'
import {
  FRAME_MEDIA_KINDS,
  isSafeFileName,
  parseFrameContext,
  type FrameMediaKind,
  type FrameMappingContext,
  type FramePlayerVersion,
  type TaskFrameContext,
} from './frame-context.js'
import { canonicalJson, sha256Hex, type MediaTime, type OutputSpec } from './mp-003-contract.js'
import { TaskError, type TaskRequest, type TaskRetryPolicy } from './task-policy.js'
import { isRecord } from './task-service-shared.js'

export const MAX_FRAME_ATTACHMENTS = 3
const FRAME_OUTPUT_MAX_BYTES = 8 * 1024 * 1024
const FRAME_TASK_KIND = 'clip_frame'

const FRAME_RETRY_POLICY: TaskRetryPolicy = {
  maxAttempts: 4,
  baseDelayMs: 100,
  maxDelayMs: 1000,
  retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
}

const CREATE_KEYS = [
  'intentKey',
  'projectRevision',
  'source',
  'selection',
  'mapping',
  'output',
  'attachmentsBefore',
]
const CREATE_OPTIONAL = ['attachments']
const SOURCE_REQUIRED = [
  'versionId',
  'fileName',
  'kind',
  'marker',
  'sha256',
  'byteSize',
  'objectVersion',
  'authorizationExpiresAt',
]
const SOURCE_OPTIONAL = ['assetId', 'width', 'height']
const POINT_KEYS = ['pts', 'timeBaseNumerator', 'timeBaseDenominator']
const MAPPING_KEYS = [
  'version',
  'timeBaseNumerator',
  'timeBaseDenominator',
  'frameIndex',
  'frameStartPts',
  'frameEndPts',
]
const SHA256 = /^[0-9a-f]{64}$/u

export type ParsedFrameJob = {
  readonly intentKey: string
  readonly attachmentsBefore: number
  readonly request: TaskRequest
  readonly digest: string
  readonly intentDigest: string
  readonly attachments?: readonly FrameAttachmentEvidence[]
}

function invalid(): never {
  throw new TaskError('INVALID_INPUT', '请求参数不合法')
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = [...required, ...optional]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key))
  )
}

function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function nonEmpty(value: unknown, max = 512): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

function parsePoint(value: unknown): MediaTime | undefined {
  if (!isRecord(value) || !exactKeys(value, POINT_KEYS)) return undefined
  if (!intInRange(value.pts, 0)) return undefined
  if (!intInRange(value.timeBaseNumerator, 1) || !intInRange(value.timeBaseDenominator, 1)) {
    return undefined
  }
  return {
    pts: value.pts,
    timeBaseNumerator: value.timeBaseNumerator,
    timeBaseDenominator: value.timeBaseDenominator,
  }
}

function parsePlayer(value: Record<string, unknown>): FramePlayerVersion | undefined {
  if (!isIdentifier(value.versionId) || !isSafeFileName(value.fileName)) return undefined
  if (typeof value.kind !== 'string' || !(FRAME_MEDIA_KINDS as readonly string[]).includes(value.kind)) {
    return undefined
  }
  if (typeof value.marker !== 'string' || value.marker.length === 0) return undefined
  return {
    versionId: value.versionId,
    fileName: value.fileName,
    kind: value.kind as FrameMediaKind,
    marker: value.marker,
  }
}

function validSourceCore(value: Record<string, unknown>): boolean {
  if (!isIdentifier(value.versionId) || !nonEmpty(value.objectVersion)) return false
  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) return false
  if (!intInRange(value.byteSize, 1)) return false
  return nonEmpty(value.authorizationExpiresAt) && !Number.isNaN(Date.parse(value.authorizationExpiresAt))
}

function validSourceOptional(value: Record<string, unknown>): boolean {
  if (value.assetId !== undefined && !isIdentifier(value.assetId)) return false
  if (value.width !== undefined && !intInRange(value.width, 1, 8192)) return false
  return value.height === undefined || intInRange(value.height, 1, 8192)
}

function buildTaskSource(value: Record<string, unknown>): TaskRequest['source'] {
  return {
    ...(value.assetId === undefined ? {} : { assetId: value.assetId as string }),
    versionId: value.versionId as string,
    sha256: value.sha256 as string,
    byteSize: value.byteSize as number,
    objectVersion: value.objectVersion as string,
    authorizationExpiresAt: new Date(value.authorizationExpiresAt as string).toISOString(),
    ...(value.width === undefined ? {} : { width: value.width as number }),
    ...(value.height === undefined ? {} : { height: value.height as number }),
  }
}

function parseSource(
  value: unknown,
): { taskSource: TaskRequest['source']; player: FramePlayerVersion } | undefined {
  if (!isRecord(value) || !exactKeys(value, SOURCE_REQUIRED, SOURCE_OPTIONAL)) return undefined
  if (!validSourceCore(value) || !validSourceOptional(value)) return undefined
  const player = parsePlayer(value)
  if (player === undefined || player.versionId !== value.versionId) return undefined
  return { taskSource: buildTaskSource(value), player }
}

function parseSelection(
  value: unknown,
  mapping: FrameMappingContext,
): { strategy: 'timestamp'; point: MediaTime } | undefined {
  if (!isRecord(value) || !exactKeys(value, ['strategy', 'point'])) return undefined
  if (value.strategy !== 'timestamp') return undefined
  const point = parsePoint(value.point)
  if (point === undefined) return undefined
  if (point.timeBaseNumerator !== mapping.timeBaseNumerator) return undefined
  if (point.timeBaseDenominator !== mapping.timeBaseDenominator) return undefined
  if (point.pts < mapping.frameStartPts || point.pts >= mapping.frameEndPts) return undefined
  return { strategy: 'timestamp', point }
}

function parseMapping(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) && exactKeys(value, MAPPING_KEYS, ['sourceFirstPts']) ? value : undefined
}

function parseSizing(value: unknown): OutputSpec['sizing'] | undefined {
  if (!isRecord(value) || !exactKeys(value, ['mode', 'maxLongEdge'])) return undefined
  if (value.mode !== 'long-edge' || !intInRange(value.maxLongEdge, 1, 1280)) return undefined
  return { mode: 'long-edge', maxLongEdge: value.maxLongEdge }
}

function parseOutput(value: unknown): OutputSpec | undefined {
  if (!isRecord(value) || !exactKeys(value, ['format', 'sizing'], ['quality'])) return undefined
  if (value.format !== 'jpeg') return undefined
  if (value.quality !== undefined && !intInRange(value.quality, 1, 100)) return undefined
  const sizing = parseSizing(value.sizing)
  if (sizing === undefined) return undefined
  return {
    format: 'jpeg',
    sizing,
    ...(value.quality === undefined ? {} : { quality: value.quality as number }),
  }
}

function parseFrameContextOf(
  input: Record<string, unknown>,
  player: FramePlayerVersion,
): TaskFrameContext | undefined {
  const mapping = parseMapping(input.mapping)
  if (mapping === undefined) return undefined
  return parseFrameContext({
    projectRevision: input.projectRevision,
    playerVersion: {
      versionId: player.versionId,
      fileName: player.fileName,
      kind: player.kind,
      marker: player.marker,
    },
    mapping,
    attachmentsBefore: input.attachmentsBefore,
  })
}

function parseAttachmentsOf(
  input: Record<string, unknown>,
  source: TaskRequest['source'],
  fileName: string,
  point: MediaTime,
  options: {
    readonly display?: { readonly width: number; readonly height: number }
    readonly sourceFirstPts?: number
  },
): readonly FrameAttachmentEvidence[] | null | undefined {
  if (input.attachments === undefined) return undefined
  const sourceFirstPts = options.sourceFirstPts
  const display = options.display ?? {
    width: source.width ?? 1920,
    height: source.height ?? 1080,
  }
  const parsed = parseFrameAttachments(input.attachments, {
    versionId: source.versionId,
    fileName,
    requestPoint: point,
    ...(sourceFirstPts === undefined ? {} : { sourceFirstPts }),
    sourceWidth: display.width,
    sourceHeight: display.height,
  })
  if (!parsed.ok) return null
  return parsed.attachments
}

function parseJobHeader(input: unknown): Record<string, unknown> | undefined {
  if (!isRecord(input) || !exactKeys(input, CREATE_KEYS, CREATE_OPTIONAL)) return undefined
  if (!isIdentifier(input.intentKey)) return undefined
  if (!intInRange(input.projectRevision, 1)) return undefined
  if (!intInRange(input.attachmentsBefore, 0, 1000)) return undefined
  return input
}

function parseJobParts(
  input: Record<string, unknown>,
  options: { readonly display?: { readonly width: number; readonly height: number } },
) {
  const source = parseSource(input.source)
  if (source === undefined) return undefined
  const frameContext = parseFrameContextOf(input, source.player)
  if (frameContext === undefined) return undefined
  const selection = parseSelection(input.selection, frameContext.mapping)
  if (selection === undefined) return undefined
  const output = parseOutput(input.output)
  if (output === undefined) return undefined
  const attachments = parseAttachmentsOf(input, source.taskSource, source.player.fileName, selection.point, {
    ...options,
    ...(frameContext.mapping.sourceFirstPts === undefined
      ? {}
      : { sourceFirstPts: frameContext.mapping.sourceFirstPts }),
  })
  if (attachments === null) return undefined
  return { source, frameContext, selection, output, attachments }
}

export function parseFrameJobInput(
  input: unknown,
  options: { readonly display?: { readonly width: number; readonly height: number } } = {},
): ParsedFrameJob {
  const valid = parseJobHeader(input)
  if (valid === undefined) invalid()
  const parts = parseJobParts(valid, options)
  if (parts === undefined) invalid()
  const { source, frameContext, selection, output, attachments } = parts
  const request: TaskRequest = {
    contractVersion: '0.2.0',
    taskKind: FRAME_TASK_KIND,
    operation: 'media.frame',
    source: source.taskSource,
    selection,
    output,
    write: { contentType: 'image/jpeg', maxBytes: FRAME_OUTPUT_MAX_BYTES },
    retryPolicy: FRAME_RETRY_POLICY,
    requiresApproval: false,
    frameContext,
    ...(attachments === undefined ? {} : { attachments }),
  }
  return {
    intentKey: valid.intentKey as string,
    attachmentsBefore: frameContext.attachmentsBefore,
    request,
    digest: sha256Hex(canonicalJson(request)),
    intentDigest: frameIntentDigest(request),
    ...(attachments === undefined ? {} : { attachments }),
  }
}

export function frameIntentDigest(request: TaskRequest): string {
  const { authorizationExpiresAt: _ignored, ...source } = request.source
  return sha256Hex(canonicalJson({ ...request, source }))
}

export function frameJobRequestOf(request: TaskRequest): {
  frameContext: TaskFrameContext
  requestPoint: MediaTime
} {
  if (request.frameContext === undefined || request.selection.strategy !== 'timestamp') {
    throw new TaskError('INVALID_INPUT', '任务不是取帧任务')
  }
  return { frameContext: request.frameContext, requestPoint: request.selection.point }
}
