import { isIdentifier } from './access-policy.js'
import type { FrameAttachmentEvidence } from './frame-attachments.js'
import { parseStoredAttachments } from './frame-stored-attachments.js'
import { parseFrameContext, type TaskFrameContext } from './frame-context.js'
import {
  canonicalJson,
  MP003_CONTRACT,
  sha256Hex,
  type MediaTime,
  type OutputSizing,
  type OutputSpec,
  type SelectionPolicy,
} from './mp-003-contract.js'
import type { EventRecord, OutboxRecord, TaskRecord } from './task-records.js'
import { TaskError, type TaskRequest, type TaskRetryPolicy } from './task-request-types.js'

export { TaskError, type TaskRequest, type TaskRetryPolicy } from './task-request-types.js'

const SHA256 = /^[0-9a-f]{64}$/u
const TASK_KIND = /^[a-z][a-z0-9_-]{0,63}$/u
const RETRYABLE_CODES = ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'] as const
const ENVELOPE_KEYS = [
  'contractVersion',
  'intentKey',
  'taskKind',
  'operation',
  'source',
  'selection',
  'output',
  'write',
  'retryPolicy',
]
const SOURCE_REQUIRED = ['versionId', 'sha256', 'byteSize', 'objectVersion', 'authorizationExpiresAt']
const WRITE_KEYS = ['contentType', 'maxBytes']
const RETRY_KEYS = ['maxAttempts', 'baseDelayMs', 'maxDelayMs', 'retryOn']

function invalid(): never {
  throw new TaskError('INVALID_INPUT', '请求参数不合法')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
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

function parseMediaTime(value: unknown): MediaTime | undefined {
  const keys = ['pts', 'timeBaseNumerator', 'timeBaseDenominator']
  if (!isRecord(value) || !exactKeys(value, keys)) return undefined
  if (!intInRange(value.pts, 0)) return undefined
  if (!intInRange(value.timeBaseNumerator, 1)) return undefined
  if (!intInRange(value.timeBaseDenominator, 1)) return undefined
  return {
    pts: value.pts,
    timeBaseNumerator: value.timeBaseNumerator,
    timeBaseDenominator: value.timeBaseDenominator,
  }
}

function parseSelection(value: unknown): SelectionPolicy | undefined {
  if (!isRecord(value)) return undefined
  if (value.strategy === 'timestamp') {
    if (!exactKeys(value, ['strategy', 'point'])) return undefined
    const point = parseMediaTime(value.point)
    return point === undefined ? undefined : { strategy: 'timestamp', point }
  }
  if (value.strategy === 'head' || value.strategy === 'tail') {
    return exactKeys(value, ['strategy']) ? { strategy: value.strategy } : undefined
  }
  return undefined
}

function parseLongEdgeSizing(value: Record<string, unknown>): OutputSizing | undefined {
  if (value.mode !== 'long-edge' || !exactKeys(value, ['mode', 'maxLongEdge'])) return undefined
  return intInRange(value.maxLongEdge, 1, 8192)
    ? { mode: 'long-edge', maxLongEdge: value.maxLongEdge }
    : undefined
}

function parseBoxSizing(value: Record<string, unknown>): OutputSizing | undefined {
  if (value.mode !== 'box' || !exactKeys(value, ['mode', 'maxWidth', 'maxHeight'])) return undefined
  if (!intInRange(value.maxWidth, 1, 8192)) return undefined
  if (!intInRange(value.maxHeight, 1, 8192)) return undefined
  return { mode: 'box', maxWidth: value.maxWidth, maxHeight: value.maxHeight }
}

function parseSizing(value: unknown): OutputSizing | undefined {
  if (!isRecord(value)) return undefined
  if (value.mode === 'long-edge') return parseLongEdgeSizing(value)
  if (value.mode === 'box') return parseBoxSizing(value)
  if (value.mode === 'source') return exactKeys(value, ['mode']) ? { mode: 'source' } : undefined
  return undefined
}

function parseQuality(format: 'jpeg' | 'png', value: unknown): { ok: boolean; quality?: number } {
  if (format === 'png') return value === undefined ? { ok: true } : { ok: false }
  if (value === undefined) return { ok: true }
  return intInRange(value, 1, 100) ? { ok: true, quality: value } : { ok: false }
}

function parseOutput(
  value: unknown,
): { output: OutputSpec; contentType: 'image/jpeg' | 'image/png' } | undefined {
  if (!isRecord(value) || !exactKeys(value, ['format', 'sizing'], ['quality'])) return undefined
  if (value.format !== 'jpeg' && value.format !== 'png') return undefined
  const format = value.format
  const quality = parseQuality(format, value.quality)
  if (!quality.ok) return undefined
  const sizing = parseSizing(value.sizing)
  if (sizing === undefined) return undefined
  const output: OutputSpec = {
    format,
    sizing,
    ...(format === 'jpeg' && quality.quality !== undefined ? { quality: quality.quality } : {}),
  }
  return { output, contentType: format === 'png' ? 'image/png' : 'image/jpeg' }
}

function isRetryableCode(value: unknown): value is string {
  return typeof value === 'string' && (RETRYABLE_CODES as readonly string[]).includes(value)
}

function parseRetryOn(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const retryOn: string[] = []
  for (const code of value) {
    if (!isRetryableCode(code) || retryOn.includes(code)) return undefined
    retryOn.push(code)
  }
  return retryOn
}

function parseRetryPolicy(value: unknown): TaskRetryPolicy | undefined {
  if (!isRecord(value) || !exactKeys(value, RETRY_KEYS)) return undefined
  if (!intInRange(value.maxAttempts, 1, 10)) return undefined
  if (!intInRange(value.baseDelayMs, 0, 60_000)) return undefined
  if (!intInRange(value.maxDelayMs, 0, 300_000)) return undefined
  if (value.maxDelayMs < value.baseDelayMs) return undefined
  const retryOn = parseRetryOn(value.retryOn)
  if (retryOn === undefined) return undefined
  return {
    maxAttempts: value.maxAttempts,
    baseDelayMs: value.baseDelayMs,
    maxDelayMs: value.maxDelayMs,
    retryOn,
  }
}

function validSourceIdentity(value: Record<string, unknown>): boolean {
  if (!nonEmpty(value.versionId) || !isIdentifier(value.versionId)) return false
  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) return false
  return intInRange(value.byteSize, 1) && nonEmpty(value.objectVersion)
}

function validSourceAuthorization(value: Record<string, unknown>): boolean {
  if (!nonEmpty(value.authorizationExpiresAt)) return false
  return !Number.isNaN(Date.parse(value.authorizationExpiresAt))
}

function validSourceOptional(value: Record<string, unknown>): boolean {
  if (value.assetId !== undefined && (!nonEmpty(value.assetId) || !isIdentifier(value.assetId))) return false
  if (value.width !== undefined && !intInRange(value.width, 1, 8192)) return false
  if (value.height !== undefined && !intInRange(value.height, 1, 8192)) return false
  return true
}

function parseSource(value: unknown): TaskRequest['source'] | undefined {
  if (!isRecord(value) || !exactKeys(value, SOURCE_REQUIRED, ['assetId', 'width', 'height'])) return undefined
  if (!validSourceIdentity(value) || !validSourceAuthorization(value) || !validSourceOptional(value)) {
    return undefined
  }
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

function parseWrite(
  value: unknown,
  output: { output: OutputSpec; contentType: 'image/jpeg' | 'image/png' },
): TaskRequest['write'] | undefined {
  if (!isRecord(value) || !exactKeys(value, WRITE_KEYS)) return undefined
  if (value.contentType !== output.contentType) return undefined
  if (!intInRange(value.maxBytes, 1)) return undefined
  return { contentType: output.contentType, maxBytes: value.maxBytes }
}

function parseHeader(
  input: Record<string, unknown>,
): { intentKey: string; taskKind: string; requiresApproval: boolean } | undefined {
  if (!nonEmpty(input.intentKey) || !isIdentifier(input.intentKey)) return undefined
  if (!nonEmpty(input.taskKind) || !TASK_KIND.test(input.taskKind)) return undefined
  if (input.operation !== 'media.frame') return undefined
  if (input.requiresApproval !== undefined && typeof input.requiresApproval !== 'boolean') return undefined
  return {
    intentKey: input.intentKey,
    taskKind: input.taskKind,
    requiresApproval: input.requiresApproval === true,
  }
}

function parseOptionalFrameContext(input: Record<string, unknown>): TaskFrameContext | null | undefined {
  return input.frameContext === undefined ? undefined : (parseFrameContext(input.frameContext) ?? null)
}

function parseOptionalAttachments(
  input: Record<string, unknown>,
): readonly FrameAttachmentEvidence[] | null | undefined {
  return input.attachments === undefined ? undefined : (parseStoredAttachments(input.attachments) ?? null)
}

function parseMediaParts(input: Record<string, unknown>) {
  const selection = parseSelection(input.selection)
  if (selection === undefined) return undefined
  const output = parseOutput(input.output)
  if (output === undefined) return undefined
  const source = parseSource(input.source)
  if (source === undefined) return undefined
  const write = parseWrite(input.write, output)
  if (write === undefined) return undefined
  return { selection, output, source, write }
}

function parseOptionalParts(input: Record<string, unknown>) {
  const frameContext = parseOptionalFrameContext(input)
  if (frameContext === null) return undefined
  const attachments = parseOptionalAttachments(input)
  if (attachments === null) return undefined
  const retryPolicy = parseRetryPolicy(input.retryPolicy)
  if (retryPolicy === undefined) return undefined
  return { frameContext, attachments, retryPolicy }
}

function parseCore(input: Record<string, unknown>): Omit<TaskRequest, 'contractVersion'> | undefined {
  const header = parseHeader(input)
  if (header === undefined) return undefined
  const media = parseMediaParts(input)
  if (media === undefined) return undefined
  const optional = parseOptionalParts(input)
  if (optional === undefined) return undefined
  const { frameContext, attachments, retryPolicy } = optional
  return {
    taskKind: header.taskKind,
    operation: 'media.frame',
    source: media.source,
    selection: media.selection,
    output: media.output.output,
    write: media.write,
    retryPolicy,
    requiresApproval: header.requiresApproval,
    ...(frameContext === undefined ? {} : { frameContext }),
    ...(attachments === undefined ? {} : { attachments }),
  }
}

export function parseTaskRequest(input: unknown): { request: TaskRequest; digest: string } {
  if (
    !isRecord(input) ||
    !exactKeys(input, ENVELOPE_KEYS, ['requiresApproval', 'frameContext', 'attachments'])
  ) {
    invalid()
  }
  if (input.contractVersion !== MP003_CONTRACT.version) invalid()
  const core = parseCore(input)
  if (core === undefined) invalid()
  const request: TaskRequest = { contractVersion: MP003_CONTRACT.version, ...core }
  return { request, digest: sha256Hex(canonicalJson(request)) }
}

export function taskRequestOf(value: unknown): TaskRequest {
  const parsed = parseTaskRequest({
    ...(isRecord(value) ? value : {}),
    intentKey: 'stored',
    contractVersion: MP003_CONTRACT.version,
  })
  return parsed.request
}

export function intentKeyOf(input: unknown): string {
  if (!isRecord(input) || !nonEmpty(input.intentKey) || !isIdentifier(input.intentKey)) invalid()
  return input.intentKey
}

export function retryDelayMs(policy: TaskRetryPolicy, attempt: number): number {
  const raw = policy.baseDelayMs * 2 ** Math.max(0, attempt - 1)
  return Math.min(policy.maxDelayMs, raw)
}

export type TaskView = {
  readonly id: string
  readonly intentKey: string
  readonly taskKind: string
  readonly operation: string
  readonly status: string
  readonly approvalStatus: string
  readonly requiresApproval: boolean
  readonly cancelRequested: boolean
  readonly cancelState: string | null
  readonly progress: number
  readonly executionId: string | null
  readonly executionStatus: string | null
  readonly usageId: string | null
  readonly output: unknown
  readonly error: unknown
  readonly source: {
    readonly assetId: string | null
    readonly versionId: string
    readonly sha256: string
    readonly byteSize: number
    readonly objectVersion: string
    readonly authorizationState: string
    readonly authorizationExpiresAt: string
  }
  readonly selection: SelectionPolicy
  readonly outputPolicy: OutputSpec
  readonly writePolicy: { readonly contentType: string; readonly maxBytes: number }
  readonly retryPolicy: TaskRetryPolicy
  readonly attempts: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly terminalAt: string | null
  readonly outbox: readonly {
    readonly id: string
    readonly operation: string
    readonly status: string
    readonly attempts: number
    readonly maxAttempts: number
    readonly nextAttemptAt: string | null
    readonly lastErrorCode: string | null
  }[]
}

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString()
}

export function taskView(task: TaskRecord, outbox: readonly OutboxRecord[]): TaskView {
  const request = taskRequestOf(task.requestJson)
  return {
    id: task.id,
    intentKey: task.intentKey,
    taskKind: task.taskKind,
    operation: task.operation,
    status: task.status,
    approvalStatus: task.approvalStatus,
    requiresApproval: task.requiresApproval,
    cancelRequested: task.cancelRequested,
    cancelState: task.cancelState,
    progress: task.progress,
    executionId: task.executionId,
    executionStatus: task.executionStatus,
    usageId: task.usageId,
    output: task.outputJson,
    error: task.errorJson,
    source: {
      assetId: task.sourceAssetId,
      versionId: task.sourceVersionId,
      sha256: task.sourceSha256,
      byteSize: task.sourceByteSize,
      objectVersion: task.sourceObjectVersion,
      authorizationState: task.authorizationState,
      authorizationExpiresAt: task.authorizationExpiresAt.toISOString(),
    },
    selection: request.selection,
    outputPolicy: request.output,
    writePolicy: request.write,
    retryPolicy: request.retryPolicy,
    attempts: task.localAttempts,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    terminalAt: iso(task.terminalAt),
    outbox: outbox.map((entry) => ({
      id: entry.id,
      operation: entry.operation,
      status: entry.status,
      attempts: entry.attempts,
      maxAttempts: entry.maxAttempts,
      nextAttemptAt: iso(entry.nextAttemptAt),
      lastErrorCode: entry.lastErrorCode,
    })),
  }
}

export function eventView(event: EventRecord): Record<string, unknown> {
  return {
    seq: event.seq,
    type: event.type,
    payload: event.payload,
    createdAt: event.createdAt.toISOString(),
  }
}
