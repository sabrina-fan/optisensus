import { asRecord, type JsonRecord } from './identity-client.ts'
import { currentReadGrant } from './jm-read-grant.ts'
import type {
  JmFinalComposeResult,
  JmFinalCompositionBlocker,
  JmFinalCompositionPolicy,
  JmFinalCompositionSegmentView,
  JmFinalCompositionSource,
  JmFinalCompositionStaleSegment,
  JmFinalCompositionView,
  JmFinalCompositionsState,
} from './jm-final-types.ts'
import { isFiniteNumber, isNonEmptyText, listOf, oneOf, textList } from './jm-review-parse-values.ts'

const taskStatuses = ['draft', 'reviewing', 'review', 'complete'] as const
const historicalReasons = ['segment_changed', 'superseded'] as const
const compositionStatuses = ['current', 'historical'] as const

function hasMissing(values: readonly unknown[]): boolean {
  for (const value of values) {
    if (value === undefined) return true
  }
  return false
}

function textField(record: JsonRecord, key: string): string | undefined {
  const value = record[key]
  return isNonEmptyText(value) ? value : undefined
}

function nullableTextField(record: JsonRecord, key: string): string | null | undefined {
  const value = record[key]
  if (value === null) return null
  return isNonEmptyText(value) ? value : undefined
}

function finiteNumberField(record: JsonRecord, key: string): number | undefined {
  const value = record[key]
  return isFiniteNumber(value) ? value : undefined
}

function nullableFiniteNumberField(record: JsonRecord, key: string): number | null | undefined {
  const value = record[key]
  if (value === null) return null
  return isFiniteNumber(value) ? value : undefined
}

function nonNegativeIntField(record: JsonRecord, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function positiveIntField(record: JsonRecord, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

function booleanField(record: JsonRecord, key: string): boolean | undefined {
  const value = record[key]
  return typeof value === 'boolean' ? value : undefined
}

function requiredTexts<const Names extends readonly string[]>(
  record: JsonRecord,
  names: Names,
): { [K in Names[number]]: string } | undefined {
  const result: Record<string, string> = {}
  for (const name of names) {
    const value = textField(record, name)
    if (value === undefined) return undefined
    result[name] = value
  }
  return result as { [K in Names[number]]: string }
}

function requiredNumbers<const Names extends readonly string[]>(
  record: JsonRecord,
  names: Names,
): { [K in Names[number]]: number } | undefined {
  const result: Record<string, number> = {}
  for (const name of names) {
    const value = finiteNumberField(record, name)
    if (value === undefined) return undefined
    result[name] = value
  }
  return result as { [K in Names[number]]: number }
}

function parseSource(value: unknown): JmFinalCompositionSource | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, ['versionId', 'fileName', 'contentType', 'sha256'] as const)
  const index = nonNegativeIntField(record, 'index')
  const versionNumber = positiveIntField(record, 'versionNumber')
  const byteSize = positiveIntField(record, 'byteSize')
  const frameCount = positiveIntField(record, 'frameCount')
  const width = positiveIntField(record, 'width')
  const height = positiveIntField(record, 'height')
  const fps = positiveIntField(record, 'fps')
  const durationSeconds = finiteNumberField(record, 'durationSeconds')
  const hasAudio = booleanField(record, 'hasAudio')
  if (
    hasMissing([
      texts,
      index,
      versionNumber,
      byteSize,
      frameCount,
      width,
      height,
      fps,
      durationSeconds,
      hasAudio,
    ])
  ) {
    return undefined
  }
  return {
    ...texts!,
    index: index!,
    versionNumber: versionNumber!,
    byteSize: byteSize!,
    durationSeconds: durationSeconds!,
    width: width!,
    height: height!,
    fps: fps!,
    frameCount: frameCount!,
    hasAudio: hasAudio!,
  }
}

function parseStale(value: unknown): JmFinalCompositionStaleSegment | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const index = nonNegativeIntField(record, 'index')
  const composedVersionNumber = positiveIntField(record, 'composedVersionNumber')
  const composedVersionId = textField(record, 'composedVersionId')
  const activeVersionId = nullableTextField(record, 'activeVersionId')
  const activeVersionNumber = nullableFiniteNumberField(record, 'activeVersionNumber')
  if (hasMissing([index, composedVersionNumber, composedVersionId, activeVersionId, activeVersionNumber])) {
    return undefined
  }
  return {
    index: index!,
    composedVersionId: composedVersionId!,
    composedVersionNumber: composedVersionNumber!,
    activeVersionId: activeVersionId!,
    activeVersionNumber: activeVersionNumber!,
  }
}

function parseOutput(value: unknown): JmFinalCompositionView['output'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, [
    'fileName',
    'contentType',
    'sha256',
    'versionId',
    'videoCodec',
    'pixelFormat',
    'audioCodec',
  ] as const)
  const numbers = requiredNumbers(record, [
    'durationSeconds',
    'width',
    'height',
    'fps',
    'audioChannels',
    'audioSampleRate',
  ] as const)
  const byteSize = positiveIntField(record, 'byteSize')
  const frameCount = positiveIntField(record, 'frameCount')
  if (hasMissing([texts, numbers, byteSize, frameCount])) return undefined
  return {
    ...texts!,
    ...numbers!,
    byteSize: byteSize!,
    frameCount: frameCount!,
  }
}

function parseAsset(value: unknown): JmFinalCompositionView['asset'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, ['assetId', 'linkId', 'name', 'category', 'purpose'] as const)
  return texts ? { ...texts } : undefined
}

function parseArchive(value: unknown): JmFinalCompositionView['archive'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, [
    'archiveId',
    'itemId',
    'archiveKey',
    'archiveDate',
    'status',
    'manifestSha256',
  ] as const)
  return texts ? { ...texts } : undefined
}

function parseLicense(value: unknown): JmFinalCompositionView['license'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, ['provider', 'confirmedAt'] as const)
  const officialWatermarkFree = booleanField(record, 'officialWatermarkFree')
  const watermarkErase = booleanField(record, 'watermarkErase')
  if (hasMissing([texts, officialWatermarkFree, watermarkErase])) return undefined
  if (texts!.provider === 'source_material') {
    if (
      record.watermarkMode !== 'preserve' ||
      record.materialAuthorized !== true ||
      officialWatermarkFree ||
      watermarkErase
    )
      return undefined
    return {
      ...texts!,
      watermarkMode: 'preserve',
      materialAuthorized: true,
      officialWatermarkFree: false,
      watermarkErase: false,
    }
  }
  if (record.watermarkMode !== undefined || record.materialAuthorized !== undefined) return undefined
  return { ...texts!, officialWatermarkFree: officialWatermarkFree!, watermarkErase: watermarkErase! }
}

function parseComposition(value: unknown): JmFinalCompositionView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, ['compositionId', 'statusLabel', 'createdAt'] as const)
  const versionNumber = positiveIntField(record, 'versionNumber')
  const status = oneOf(record.status, compositionStatuses)
  const isCurrent = booleanField(record, 'isCurrent')
  const historicalReason =
    record.historicalReason === null ? null : oneOf(record.historicalReason, historicalReasons)
  const historicalReasonLabel =
    record.historicalReasonLabel === null ? null : textField(record, 'historicalReasonLabel')
  const staleSegments = listOf(record.staleSegments, parseStale)
  const sourceSegments = listOf(record.sourceSegments, parseSource)
  const output = parseOutput(record.output)
  const asset = parseAsset(record.asset)
  const archive = parseArchive(record.archive)
  const license = parseLicense(record.license)
  if (
    hasMissing([
      texts,
      versionNumber,
      status,
      isCurrent,
      historicalReason,
      historicalReasonLabel,
      staleSegments,
      sourceSegments,
      output,
      asset,
      archive,
      license,
    ])
  ) {
    return undefined
  }
  return {
    compositionId: texts!.compositionId,
    versionNumber: versionNumber!,
    status: status!,
    statusLabel: texts!.statusLabel,
    isCurrent: isCurrent!,
    historicalReason: historicalReason!,
    historicalReasonLabel: historicalReasonLabel!,
    staleSegments: staleSegments!,
    sourceSegments: sourceSegments!,
    output: output!,
    asset: asset!,
    archive: archive!,
    license: license!,
    createdAt: texts!.createdAt,
  }
}

function parsePolicyFormat(value: unknown): JmFinalCompositionPolicy['composition'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, ['videoCodec', 'pixelFormat', 'audioCodec'] as const)
  const numbers = requiredNumbers(record, [
    'width',
    'height',
    'fps',
    'audioChannels',
    'audioSampleRate',
  ] as const)
  if (hasMissing([texts, numbers])) return undefined
  return { ...texts!, ...numbers! }
}

function parseBilling(value: unknown): JmFinalCompositionPolicy['billing'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const note = textField(record, 'note')
  const submitsToJimeng = booleanField(record, 'submitsToJimeng')
  const consumesCredits = booleanField(record, 'consumesCredits')
  if (hasMissing([note, submitsToJimeng, consumesCredits])) return undefined
  return { note: note!, submitsToJimeng: submitsToJimeng!, consumesCredits: consumesCredits! }
}

function parsePolicyLicense(value: unknown): JmFinalCompositionPolicy['license'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTexts(record, ['provider', 'note'] as const)
  const required = booleanField(record, 'officialWatermarkFreeRequired')
  const eraseDefault = booleanField(record, 'watermarkEraseDefault')
  const eraseEnabled = booleanField(record, 'watermarkEraseEnabled')
  if (hasMissing([texts, required, eraseDefault, eraseEnabled])) return undefined
  return {
    ...texts!,
    preserveOriginalAllowed: record.preserveOriginalAllowed === true,
    officialWatermarkFreeRequired: required!,
    watermarkEraseDefault: eraseDefault!,
    watermarkEraseEnabled: eraseEnabled!,
  }
}

function parsePolicy(value: unknown): JmFinalCompositionPolicy | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const composition = parsePolicyFormat(record.composition)
  const billing = parseBilling(record.billing)
  const license = parsePolicyLicense(record.license)
  const limitations = textList(record.limitations)
  if (hasMissing([composition, billing, license, limitations])) return undefined
  return { composition: composition!, billing: billing!, license: license!, limitations: limitations! }
}

function parseBlocker(value: unknown): JmFinalCompositionBlocker | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const message = textField(record, 'message')
  const code = textField(record, 'code')
  const segmentIndex = nullableFiniteNumberField(record, 'segmentIndex')
  if (hasMissing([message, code, segmentIndex])) return undefined
  return { segmentIndex: segmentIndex!, code: code!, message: message! }
}

function parseSegmentView(value: unknown): JmFinalCompositionSegmentView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const index = nonNegativeIntField(record, 'index')
  const state = textField(record, 'state')
  const activeVersionId = nullableTextField(record, 'activeVersionId')
  const versionNumber = nullableFiniteNumberField(record, 'versionNumber')
  const fileName = nullableTextField(record, 'fileName')
  const sha256 = nullableTextField(record, 'sha256')
  const byteSize = nullableFiniteNumberField(record, 'byteSize')
  if (hasMissing([index, state, activeVersionId, versionNumber, fileName, sha256, byteSize])) {
    return undefined
  }
  return {
    index: index!,
    activeVersionId: activeVersionId!,
    versionNumber: versionNumber!,
    state: state!,
    fileName: fileName!,
    sha256: sha256!,
    byteSize: byteSize!,
  }
}

function parseStateFields(body: JsonRecord): JmFinalCompositionsState | undefined {
  const policy = parsePolicy(body.policy)
  const taskStatus = oneOf(body.taskStatus, taskStatuses)
  const taskId = textField(body, 'taskId')
  const ready = booleanField(body, 'ready')
  const blockers = listOf(body.blockers, parseBlocker)
  const segments = listOf(body.segments, parseSegmentView)
  const compositions = listOf(body.compositions, parseComposition)
  const currentCompositionId = nullableTextField(body, 'currentCompositionId')
  if (
    hasMissing([policy, taskStatus, taskId, ready, blockers, segments, compositions, currentCompositionId])
  ) {
    return undefined
  }
  return {
    policy: policy!,
    taskId: taskId!,
    taskStatus: taskStatus!,
    ready: ready!,
    blockers: blockers!,
    segments: segments!,
    currentCompositionId: currentCompositionId!,
    compositions: compositions!,
  }
}

export function parseFinalCompositionsEnvelope(payload: unknown): JmFinalCompositionsState | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseStateFields(body)
}

export function parseFinalComposeEnvelope(payload: unknown): JmFinalComposeResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !Object.hasOwn(body, 'composition')) return undefined
  const state = parseFinalCompositionsEnvelope(body.state)
  const composition = parseComposition(body.composition)
  if (!state || !composition) return undefined
  return { state, composition }
}

export function parseFinalReadGrantEnvelope(
  payload: unknown,
  purpose: 'preview' | 'transfer',
): { url: string; versionId: string; purpose: string } | undefined {
  const body = asRecord(payload)
  const grant = asRecord(body?.grant)
  if (!body || body.status !== 'ok' || !grant) return undefined
  const texts = currentReadGrant(
    requiredTexts(grant, ['url', 'method', 'expiresAt', 'purpose', 'versionId'] as const),
    purpose,
  )
  if (!texts) return undefined
  return { url: texts.url, versionId: texts.versionId, purpose: texts.purpose }
}
