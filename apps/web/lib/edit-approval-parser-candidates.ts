import type {
  EditBinding,
  EditCandidate,
  EditFrameCandidate,
  EditLayoutCandidate,
} from './edit-approval-types.ts'
import {
  MODES,
  isRecord,
  nullableStr,
  num,
  oneOf,
  parseInterval,
  parsePlaybackField,
  parseSampleRange,
  parseTimeline,
  pickStrings,
  strList,
  type Rec,
} from './edit-approval-parser-primitives.ts'

function parseReferenceSource(value: unknown): EditBinding['referenceSource'] | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['assetId', 'versionId', 'fileName', 'sha256', 'durationSeconds'])
  return strings ?? undefined
}

export function parseBinding(value: unknown): EditBinding | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, [
    'animationSnapshotId',
    'animationSnapshotDigest',
    'animationTitle',
    'proposalId',
    'proposalBindingKey',
    'proposalTitle',
    'proposalLayoutKey',
  ])
  const proposalRevision = num(value.proposalRevision)
  const proposalKind = oneOf(value.proposalKind, MODES)
  const analysisId = nullableStr(value.analysisId)
  const referenceInterval = value.referenceInterval === null ? null : parseInterval(value.referenceInterval)
  const referenceSource = parseReferenceSource(value.referenceSource)
  if (
    !strings ||
    proposalRevision === undefined ||
    !proposalKind ||
    analysisId === undefined ||
    referenceInterval === undefined ||
    referenceSource === undefined
  ) {
    return undefined
  }
  return {
    ...strings,
    proposalRevision,
    proposalKind,
    analysisId,
    referenceInterval,
    referenceSource,
  }
}

function validBox(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((v) => typeof v === 'number' && v >= 0 && v <= 100)
  )
}

export function parseLayoutCandidate(value: Rec): EditLayoutCandidate | undefined {
  const slot = oneOf(value.slot, ['A', 'B', 'C'] as const)
  const strings = pickStrings(value, ['id', 'layoutKey', 'name', 'family', 'description', 'typography'])
  const palette = strList(value.palette)
  const motionNotes = strList(value.motionNotes)
  const variant = num(value.variant)
  if (!slot || !strings || !palette || !motionNotes || variant === undefined) return undefined
  const boxes = value.boxes
  const geometry =
    isRecord(boxes) && validBox(boxes.image) && validBox(boxes.title)
      ? { boxes: { image: boxes.image, title: boxes.title } }
      : {}
  return { kind: 'layout', slot, ...strings, palette, motionNotes, variant, ...geometry }
}

export function parseFrameCandidate(value: unknown): EditFrameCandidate | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, [
    'id',
    'requestedSeconds',
    'pointSeconds',
    'actualSeconds',
    'versionId',
    'fileName',
    'sha256',
  ])
  const index = num(value.index)
  const fraction = num(value.fraction)
  const byteSize = num(value.byteSize)
  const width = num(value.width)
  const height = num(value.height)
  const range = parseInterval(value.range)
  const playback = parsePlaybackField(value.playback)
  if (
    !strings ||
    index === undefined ||
    fraction === undefined ||
    byteSize === undefined ||
    width === undefined ||
    height === undefined ||
    !range ||
    !playback
  ) {
    return undefined
  }
  return { kind: 'frame', index, fraction, ...strings, byteSize, width, height, range, ...playback }
}

export function parseCandidate(value: unknown): EditCandidate | undefined {
  if (!isRecord(value)) return undefined
  if (value.kind === 'layout') return parseLayoutCandidate(value)
  if (value.kind === 'frame') return parseFrameCandidate(value)
  return undefined
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
function digest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/iu.test(value)
}
function parseCutIds(value: Rec) {
  const cutPointIds = strList(value.cutPointIds)
  if (
    !cutPointIds?.length ||
    cutPointIds.some((id) => !id.trim()) ||
    new Set(cutPointIds).size !== cutPointIds.length
  )
    return undefined
  return cutPointIds
}
function originalVersion(value: Rec) {
  if (value.version === 1) return { version: 1 as const }
  const { editorRevision, editorDigest, subtitleDigest, removedFrames } = value
  if (
    value.version !== 2 ||
    !positiveInteger(editorRevision) ||
    !positiveInteger(removedFrames) ||
    !digest(editorDigest) ||
    !digest(subtitleDigest)
  )
    return undefined
  const cutPointIds = parseCutIds(value)
  if (!cutPointIds) return undefined
  return { version: 2 as const, editorRevision, editorDigest, subtitleDigest, removedFrames, cutPointIds }
}
export function parseOriginalBinding(value: unknown): EditBinding['original'] | undefined {
  if (!isRecord(value)) return undefined
  const version = originalVersion(value)
  const byteSize = num(value.byteSize)
  const sha256 = nullableStr(value.sha256)
  const assetId = nullableStr(value.assetId)
  const versionId = nullableStr(value.versionId)
  const timeline = parseTimeline(value.timeline)
  const sampleRange = parseSampleRange(value.sampleRange)
  if (
    version === undefined ||
    byteSize === undefined ||
    !sha256 ||
    !assetId ||
    !versionId ||
    !timeline ||
    !sampleRange
  ) {
    return undefined
  }
  return { ...version, assetId, versionId, sha256, byteSize, timeline, sampleRange }
}
