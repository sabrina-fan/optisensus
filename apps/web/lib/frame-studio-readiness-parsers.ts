import { asRecord, type JsonRecord } from './identity-client.ts'
import type {
  StudioDisplay,
  StudioProbe,
  StudioReadinessResponse,
  StudioReadinessView,
  StudioSource,
} from './frame-studio-api-types.ts'
import { missing, numberField, parseMapping, safeRotation, stringOf } from './frame-studio-api-primitives.ts'

type ProbeFields = {
  readonly width: number
  readonly height: number
  readonly rotation: number
  readonly firstPts: number
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
  readonly endConfirmed: boolean
}

function probeFieldsOf(row: JsonRecord): ProbeFields | undefined {
  const width = numberField(row.width)
  const height = numberField(row.height)
  const rotation = numberField(row.rotation)
  const firstPts = numberField(row.firstPts)
  const durationPts = numberField(row.durationPts)
  const timeBaseNumerator = numberField(row.timeBaseNumerator)
  const timeBaseDenominator = numberField(row.timeBaseDenominator)
  const frameRateNumerator = numberField(row.frameRateNumerator)
  const frameRateDenominator = numberField(row.frameRateDenominator)
  const endConfirmed = typeof row.endConfirmed === 'boolean' ? row.endConfirmed : undefined
  if (
    missing([
      width,
      height,
      rotation,
      firstPts,
      durationPts,
      timeBaseNumerator,
      timeBaseDenominator,
      frameRateNumerator,
      frameRateDenominator,
      endConfirmed,
    ])
  ) {
    return undefined
  }
  return {
    width: width!,
    height: height!,
    rotation: rotation!,
    firstPts: firstPts!,
    durationPts: durationPts!,
    timeBaseNumerator: timeBaseNumerator!,
    timeBaseDenominator: timeBaseDenominator!,
    frameRateNumerator: frameRateNumerator!,
    frameRateDenominator: frameRateDenominator!,
    endConfirmed: endConfirmed!,
  }
}

function parseProbe(value: unknown): StudioProbe | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const fields = probeFieldsOf(row)
  if (!fields) return undefined
  return {
    width: fields.width,
    height: fields.height,
    codedWidth: numberField(row.codedWidth) ?? fields.width,
    codedHeight: numberField(row.codedHeight) ?? fields.height,
    rotation: safeRotation(fields.rotation),
    firstPts: fields.firstPts,
    durationPts: fields.durationPts,
    timeBaseNumerator: fields.timeBaseNumerator,
    timeBaseDenominator: fields.timeBaseDenominator,
    frameRateNumerator: fields.frameRateNumerator,
    frameRateDenominator: fields.frameRateDenominator,
    endConfirmed: fields.endConfirmed,
    hasAudio: row.hasAudio === true,
    videoCodec: stringOf(row.videoCodec) ?? '',
    formatName: stringOf(row.formatName) ?? '',
    assetVersionId: stringOf(row.assetVersionId) ?? '',
    sourceObjectVersion: stringOf(row.sourceObjectVersion) ?? '',
  }
}

function displayFieldsOf(row: JsonRecord):
  | {
      displayWidth: number
      displayHeight: number
      rotation: number
      screenshotWidth: number
      screenshotHeight: number
    }
  | undefined {
  const displayWidth = numberField(row.displayWidth)
  const displayHeight = numberField(row.displayHeight)
  const rotation = numberField(row.rotation)
  const screenshotWidth = numberField(row.screenshotWidth)
  const screenshotHeight = numberField(row.screenshotHeight)
  if (missing([displayWidth, displayHeight, rotation, screenshotWidth, screenshotHeight])) {
    return undefined
  }
  return {
    displayWidth: displayWidth!,
    displayHeight: displayHeight!,
    rotation: rotation!,
    screenshotWidth: screenshotWidth!,
    screenshotHeight: screenshotHeight!,
  }
}

function parseDisplay(value: unknown): StudioDisplay | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const fields = displayFieldsOf(row)
  if (!fields) return undefined
  return {
    displayWidth: fields.displayWidth,
    displayHeight: fields.displayHeight,
    rotation: safeRotation(fields.rotation),
    screenshotWidth: fields.screenshotWidth,
    screenshotHeight: fields.screenshotHeight,
  }
}

function sourceFieldsOf(row: JsonRecord):
  | {
      versionId: string
      fileName: string
      sha256: string
      byteSize: number
      objectVersion: string
      contentType: string
    }
  | undefined {
  const versionId = stringOf(row.versionId)
  const fileName = stringOf(row.fileName)
  const sha256 = stringOf(row.sha256)
  const byteSize = numberField(row.byteSize)
  const objectVersion = stringOf(row.objectVersion)
  const contentType = stringOf(row.contentType)
  if (missing([versionId, fileName, sha256, byteSize, objectVersion, contentType])) return undefined
  return {
    versionId: versionId!,
    fileName: fileName!,
    sha256: sha256!,
    byteSize: byteSize!,
    objectVersion: objectVersion!,
    contentType: contentType!,
  }
}

function parseSource(value: unknown): StudioSource | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const fields = sourceFieldsOf(row)
  if (!fields) return undefined
  return {
    assetId: typeof row.assetId === 'string' ? row.assetId : null,
    ...fields,
  }
}

const READINESS_STATES = new Set(['uploading', 'confirming', 'locatable', 'failed'])

function readinessUploadOf(value: unknown): StudioReadinessView['upload'] | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  return {
    status: stringOf(row.status) ?? '',
    uploadedPartCount: numberField(row.uploadedPartCount) ?? 0,
    partCount: numberField(row.partCount) ?? 0,
    ...(typeof row.expiresAt === 'string' ? { expiresAt: row.expiresAt } : {}),
    ...(typeof row.versionId === 'string' ? { versionId: row.versionId } : {}),
  }
}

function viewOptionalsOf(
  row: JsonRecord,
): Pick<StudioReadinessView, 'upload' | 'probe' | 'display' | 'mapping'> {
  const upload = readinessUploadOf(row.upload)
  const probe = parseProbe(row.probe)
  const display = parseDisplay(row.display)
  const mapping = parseMapping(row.mapping)
  return {
    ...(upload === undefined ? {} : { upload }),
    ...(probe === undefined ? {} : { probe }),
    ...(display === undefined ? {} : { display }),
    ...(mapping === undefined ? {} : { mapping }),
  }
}

function readinessViewOf(value: unknown): StudioReadinessView | undefined {
  const view = asRecord(value)
  if (!view) return undefined
  const state = stringOf(view.state)
  const reasonValue = view.reason === null ? null : stringOf(view.reason)
  const message = stringOf(view.message)
  if (missing([state, message])) return undefined
  if (!READINESS_STATES.has(state!)) return undefined
  return {
    state: state as StudioReadinessView['state'],
    reason: reasonValue ?? null,
    message: message!,
    ...viewOptionalsOf(view),
  }
}

function readinessDetailsOf(row: JsonRecord): Partial<StudioReadinessResponse> {
  const source = parseSource(row.source)
  const probe = parseProbe(row.probe)
  const display = parseDisplay(row.display)
  const mapping = parseMapping(row.mapping)
  return {
    ...(source === undefined ? {} : { source }),
    ...(probe === undefined ? {} : { probe }),
    ...(display === undefined ? {} : { display }),
    ...(mapping === undefined ? {} : { mapping }),
  }
}

export function parseStudioReadiness(payload: unknown): StudioReadinessResponse | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const outer = asRecord(row.readiness)
  if (!outer) return undefined
  const view = asRecord(outer.readiness)
  if (!view) return undefined
  const readiness = readinessViewOf(view)
  if (!readiness) return undefined
  return { readiness, ...readinessDetailsOf(outer) }
}
