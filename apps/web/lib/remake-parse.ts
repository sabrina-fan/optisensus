import { invalidResponse } from './remake-http.ts'
import type {
  RemakeBasis,
  RemakeFrame,
  RemakeFrameError,
  RemakePoint,
  RemakeProbe,
  RemakeProjectOption,
  RemakeProjects,
  RemakeReference,
  RemakeResult,
} from './remake-types.ts'
import { asRecord, finiteNumber, nullableText, text } from './remake-values.ts'

const PROBE_NUMERIC_KEYS = [
  'width',
  'height',
  'codedWidth',
  'codedHeight',
  'rotation',
  'firstPts',
  'durationPts',
  'timeBaseNumerator',
  'timeBaseDenominator',
  'frameRateNumerator',
  'frameRateDenominator',
] as const
const REFERENCE_TEXT_KEYS = [
  'id',
  'assetId',
  'sourceVersionId',
  'sourceObjectVersion',
  'sha256',
  'contentType',
  'fileName',
  'createdAt',
] as const
const BASIS_SOURCE_TEXT_KEYS = ['sourceVersionId', 'sourceObjectVersion', 'sourceSha256'] as const
const BASIS_TIMING_TEXT_KEYS = [
  'requestedSeconds',
  'pointSeconds',
  'durationSeconds',
  'frameDurationSeconds',
  'actualSeconds',
] as const
const BASIS_OUTPUT_TEXT_KEYS = ['contentType', 'sha256', 'objectVersion'] as const
const BASIS_SOURCE_NUMBER_KEYS = ['sourceByteSize', 'sourceWidth', 'sourceHeight'] as const
const BASIS_OUTPUT_NUMBER_KEYS = ['byteSize', 'width', 'height'] as const
const FRAME_TEXT_KEYS = [
  'id',
  'referenceId',
  'requestKey',
  'taskId',
  'intentKey',
  'taskStatus',
  'createdAt',
  'updatedAt',
] as const

function requiredTexts<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
): Record<K, string> | undefined {
  const values = {} as Record<K, string>
  for (const key of keys) {
    const value = text(record[key])
    if (!value) return undefined
    values[key] = value
  }
  return values
}

function presentTexts<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
): Record<K, string> | undefined {
  const values = {} as Record<K, string>
  for (const key of keys) {
    const value = text(record[key])
    if (value === undefined) return undefined
    values[key] = value
  }
  return values
}

function finiteNumbers<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
): Record<K, number> | undefined {
  const values = {} as Record<K, number>
  for (const key of keys) {
    const value = finiteNumber(record[key])
    if (value === undefined) return undefined
    values[key] = value
  }
  return values
}

function parsePoint(value: unknown): RemakePoint | undefined {
  const point = asRecord(value)
  if (!point) return undefined
  const pts = finiteNumber(point.pts)
  const timeBaseNumerator = finiteNumber(point.timeBaseNumerator)
  const timeBaseDenominator = finiteNumber(point.timeBaseDenominator)
  if (pts === undefined || timeBaseNumerator === undefined || timeBaseDenominator === undefined) {
    return undefined
  }
  return { pts, timeBaseNumerator, timeBaseDenominator }
}

function parseProbeText(probe: Record<string, unknown>) {
  const assetVersionId = text(probe.assetVersionId)
  const sourceObjectVersion = text(probe.sourceObjectVersion)
  const videoCodec = text(probe.videoCodec)
  const formatName = text(probe.formatName)
  if (!assetVersionId || !sourceObjectVersion || !videoCodec || !formatName) return undefined
  return { assetVersionId, sourceObjectVersion, videoCodec, formatName }
}

function parseProbeFlags(probe: Record<string, unknown>) {
  if (typeof probe.endConfirmed !== 'boolean' || typeof probe.hasAudio !== 'boolean') {
    return undefined
  }
  return { endConfirmed: probe.endConfirmed, hasAudio: probe.hasAudio }
}

function parseProbeOptional(
  probe: Record<string, unknown>,
): Pick<RemakeProbe, 'endReason' | 'audioCodec'> | undefined {
  if (probe.endReason !== undefined && typeof probe.endReason !== 'string') return undefined
  if (probe.audioCodec !== undefined && typeof probe.audioCodec !== 'string') return undefined
  return {
    ...(probe.endReason === undefined ? {} : { endReason: probe.endReason as string }),
    ...(probe.audioCodec === undefined ? {} : { audioCodec: probe.audioCodec as string }),
  }
}

function parseProbe(value: unknown): RemakeProbe | undefined {
  const probe = asRecord(value)
  if (!probe) return undefined
  const identity = parseProbeText(probe)
  const flags = parseProbeFlags(probe)
  const numbers = finiteNumbers(probe, PROBE_NUMERIC_KEYS)
  const optional = parseProbeOptional(probe)
  if (!identity || !flags || !numbers || !optional) return undefined
  return {
    assetVersionId: identity.assetVersionId,
    sourceObjectVersion: identity.sourceObjectVersion,
    width: numbers.width,
    height: numbers.height,
    codedWidth: numbers.codedWidth,
    codedHeight: numbers.codedHeight,
    rotation: numbers.rotation,
    firstPts: numbers.firstPts,
    durationPts: numbers.durationPts,
    timeBaseNumerator: numbers.timeBaseNumerator,
    timeBaseDenominator: numbers.timeBaseDenominator,
    frameRateNumerator: numbers.frameRateNumerator,
    frameRateDenominator: numbers.frameRateDenominator,
    endConfirmed: flags.endConfirmed,
    ...optional,
    hasAudio: flags.hasAudio,
    videoCodec: identity.videoCodec,
    formatName: identity.formatName,
  }
}

function parseReference(value: unknown): RemakeReference | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const fields = requiredTexts(record, REFERENCE_TEXT_KEYS)
  const byteSize = finiteNumber(record.byteSize)
  const durationSeconds = nullableText(record.durationSeconds)
  const probe = parseProbe(record.probe)
  if (!fields || byteSize === undefined || durationSeconds === undefined || !probe) {
    return undefined
  }
  return {
    id: fields.id,
    assetId: fields.assetId,
    sourceVersionId: fields.sourceVersionId,
    sourceObjectVersion: fields.sourceObjectVersion,
    sha256: fields.sha256,
    byteSize,
    contentType: fields.contentType,
    fileName: fields.fileName,
    durationSeconds,
    probe,
    createdAt: fields.createdAt,
  }
}

type BasisCore = {
  readonly output: Record<string, unknown>
  readonly selection: { strategy: 'timestamp'; point: RemakePoint }
  readonly actual: RemakePoint
}

function parseBasisCore(record: Record<string, unknown>): BasisCore | undefined {
  const output = asRecord(record.output)
  const selection = asRecord(record.selection)
  const point = parsePoint(selection?.point)
  const actual = parsePoint(record.actual)
  if (!output || !selection || selection.strategy !== 'timestamp' || !point || !actual) {
    return undefined
  }
  return { output, selection: { strategy: 'timestamp', point }, actual }
}

function parseBasis(value: unknown): RemakeBasis | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const core = parseBasisCore(record)
  if (!core) return undefined
  const sourceText = requiredTexts(record, BASIS_SOURCE_TEXT_KEYS)
  const timingText = presentTexts(record, BASIS_TIMING_TEXT_KEYS)
  const outputText = requiredTexts(core.output, BASIS_OUTPUT_TEXT_KEYS)
  const sourceNumbers = finiteNumbers(record, BASIS_SOURCE_NUMBER_KEYS)
  const outputNumbers = finiteNumbers(core.output, BASIS_OUTPUT_NUMBER_KEYS)
  if (!sourceText || !timingText || !outputText || !sourceNumbers || !outputNumbers) {
    return undefined
  }
  return {
    sourceVersionId: sourceText.sourceVersionId,
    sourceObjectVersion: sourceText.sourceObjectVersion,
    sourceSha256: sourceText.sourceSha256,
    sourceByteSize: sourceNumbers.sourceByteSize,
    sourceWidth: sourceNumbers.sourceWidth,
    sourceHeight: sourceNumbers.sourceHeight,
    requestedSeconds: timingText.requestedSeconds,
    pointSeconds: timingText.pointSeconds,
    durationSeconds: timingText.durationSeconds,
    frameDurationSeconds: timingText.frameDurationSeconds,
    selection: core.selection,
    actual: core.actual,
    actualSeconds: timingText.actualSeconds,
    output: {
      contentType: outputText.contentType,
      sha256: outputText.sha256,
      byteSize: outputNumbers.byteSize,
      objectVersion: outputText.objectVersion,
      width: outputNumbers.width,
      height: outputNumbers.height,
    },
  }
}

function parseFrameError(value: unknown): RemakeFrameError | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const code = text(record.code)
  const message = text(record.message)
  if (!code || !message) return undefined
  if (record.reason !== undefined && typeof record.reason !== 'string') return undefined
  return {
    code,
    message,
    ...(record.reason === undefined ? {} : { reason: record.reason as string }),
  }
}

function isFrameStatus(value: unknown): value is RemakeFrame['status'] {
  return value === 'pending' || value === 'ready' || value === 'rejected'
}

function parseFrameNullables(record: Record<string, unknown>) {
  const requestedSeconds = text(record.requestedSeconds)
  const pointSeconds = nullableText(record.pointSeconds)
  const durationSeconds = nullableText(record.durationSeconds)
  const executionId = nullableText(record.executionId)
  const usageId = nullableText(record.usageId)
  const verifiedAt = nullableText(record.verifiedAt)
  if (
    requestedSeconds === undefined ||
    pointSeconds === undefined ||
    durationSeconds === undefined ||
    executionId === undefined ||
    usageId === undefined ||
    verifiedAt === undefined
  ) {
    return undefined
  }
  return { requestedSeconds, pointSeconds, durationSeconds, executionId, usageId, verifiedAt }
}

function parseFrame(value: unknown): RemakeFrame | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const fields = requiredTexts(record, FRAME_TEXT_KEYS)
  if (!fields) return undefined
  const status = record.status
  if (!isFrameStatus(status)) return undefined
  const nullable = parseFrameNullables(record)
  const error = parseFrameError(record.error)
  const basis = record.basis === null ? null : parseBasis(record.basis)
  if (!nullable || error === undefined || basis === undefined) return undefined
  return {
    id: fields.id,
    referenceId: fields.referenceId,
    requestKey: fields.requestKey,
    status,
    requestedSeconds: nullable.requestedSeconds,
    pointSeconds: nullable.pointSeconds,
    durationSeconds: nullable.durationSeconds,
    selection: record.selection,
    taskId: fields.taskId,
    intentKey: fields.intentKey,
    taskStatus: fields.taskStatus,
    executionId: nullable.executionId,
    usageId: nullable.usageId,
    error,
    basis,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
    verifiedAt: nullable.verifiedAt,
  }
}

export function parseProjects(
  payload: Record<string, unknown>,
  status: number,
): RemakeResult<RemakeProjects> {
  if (payload.status !== 'ok' || typeof payload.canWrite !== 'boolean' || !Array.isArray(payload.projects)) {
    return invalidResponse(status)
  }
  const projects: RemakeProjectOption[] = []
  for (const item of payload.projects) {
    const record = asRecord(item)
    if (!record) return invalidResponse(status)
    const id = text(record.id)
    const name = text(record.name)
    const updatedAt = text(record.updatedAt)
    if (!id || !name || !updatedAt || typeof record.canWrite !== 'boolean') {
      return invalidResponse(status)
    }
    projects.push({ id, name, updatedAt, canWrite: record.canWrite })
  }
  return { ok: true, status, value: { canWrite: payload.canWrite, projects } }
}

export function parseReferences(
  payload: Record<string, unknown>,
  status: number,
): RemakeResult<RemakeReference[]> {
  if (payload.status !== 'ok' || !Array.isArray(payload.references)) return invalidResponse(status)
  const references: RemakeReference[] = []
  for (const item of payload.references) {
    const reference = parseReference(item)
    if (!reference) return invalidResponse(status)
    references.push(reference)
  }
  return { ok: true, status, value: references }
}

export function parseFrameReply(payload: Record<string, unknown>, status: number): RemakeResult<RemakeFrame> {
  if (payload.status !== 'ok') return invalidResponse(status)
  const frame = parseFrame(payload.frame)
  return frame ? { ok: true, status, value: frame } : invalidResponse(status)
}

export { parseFrame, parseReference }
