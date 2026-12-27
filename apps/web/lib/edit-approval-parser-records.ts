import type {
  EditApprovalEvent,
  EditApprovalRecord,
  EditApprovalSummary,
  EditFrameCandidate,
  EditLayoutCandidate,
  EditRenderArtifact,
  EditScreenshotSnapshot,
  EditVerification,
} from './edit-approval-types.ts'
import {
  MODES,
  STAGES,
  bool,
  isRecord,
  nullableNum,
  nullableStr,
  num,
  oneOf,
  parseArray,
  parsePlaybackField,
  parseTimeline,
  parseSampleRange,
  pickNullableStrings,
  pickNumbers,
  pickStrings,
  str,
  strList,
  type Rec,
} from './edit-approval-parser-primitives.ts'
import { parseBinding, parseFrameCandidate, parseLayoutCandidate } from './edit-approval-parser-candidates.ts'

function parseVerification(value: unknown): EditVerification | undefined {
  if (!isRecord(value)) return undefined
  const ok = bool(value.ok)
  const passed = num(value.passed)
  const total = num(value.total)
  const failures = strList(value.failures)
  if (ok === undefined || passed === undefined || total === undefined || !failures) return undefined
  return { ok, passed, total, failures }
}

type ArtifactBase = Pick<
  EditRenderArtifact,
  | 'renderId'
  | 'outputVersionId'
  | 'outputSha256'
  | 'outputBytes'
  | 'fileName'
  | 'width'
  | 'height'
  | 'fps'
  | 'frames'
  | 'durationSeconds'
  | 'flowVersion'
  | 'actorUserId'
  | 'createdAt'
  | 'snapshotDigest'
  | 'screenshotSnapshotDigest'
  | 'verification'
>

function parseArtifactBase(value: Rec): ArtifactBase | undefined {
  const strings = pickStrings(value, [
    'renderId',
    'outputVersionId',
    'outputSha256',
    'fileName',
    'actorUserId',
    'createdAt',
  ])
  if (!strings) return undefined
  const numbers = pickNumbers(value, [
    'outputBytes',
    'width',
    'height',
    'fps',
    'frames',
    'durationSeconds',
    'flowVersion',
  ])
  if (!numbers) return undefined
  const nullable = pickNullableStrings(value, ['snapshotDigest', 'screenshotSnapshotDigest'])
  if (!nullable || nullable.snapshotDigest === null || nullable.screenshotSnapshotDigest === null) {
    return undefined
  }
  const verification = parseVerification(value.verification)
  if (!verification) return undefined
  return {
    ...strings,
    ...numbers,
    snapshotDigest: nullable.snapshotDigest,
    screenshotSnapshotDigest: nullable.screenshotSnapshotDigest,
    verification,
  }
}

export function parseArtifact(value: unknown): EditRenderArtifact | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const base = parseArtifactBase(value)
  if (!base) return undefined
  const playback = parsePlaybackField(value.playback)
  if (!playback) return undefined
  const approvalId = nullableStr(value.approvalId)
  const approvedByUserId = nullableStr(value.approvedByUserId)
  if (approvalId === undefined || approvedByUserId === undefined) return undefined
  const artifact = { ...base, approvalId, approvedByUserId, ...playback }
  if (value.subtitleSrt === undefined) return artifact
  return typeof value.subtitleSrt === 'string' ? { ...artifact, subtitleSrt: value.subtitleSrt } : undefined
}

type ApprovalCore = Pick<
  EditApprovalRecord,
  'id' | 'stage' | 'decision' | 'status' | 'version' | 'actorUserId' | 'decidedAt'
>

function parseApprovalCore(value: Rec): ApprovalCore | undefined {
  const id = str(value.id)
  const stage = oneOf(value.stage, ['screenshots', 'sample'] as const)
  const decision = oneOf(value.decision, ['approved', 'rejected'] as const)
  const status = oneOf(value.status, ['active', 'invalidated', 'revoked', 'rejected'] as const)
  const version = num(value.version)
  const actorUserId = str(value.actorUserId)
  const decidedAt = str(value.decidedAt)
  if (!id || !stage || !decision || !status || version === undefined || !actorUserId || !decidedAt) {
    return undefined
  }
  return { id, stage, decision, status, version, actorUserId, decidedAt }
}

function parseApproval(value: unknown): EditApprovalRecord | undefined {
  if (!isRecord(value)) return undefined
  const core = parseApprovalCore(value)
  if (!core) return undefined
  const nullable = pickNullableStrings(value, [
    'snapshotDigest',
    'sampleRenderId',
    'sampleOutputSha256',
    'reason',
    'invalidatedAt',
    'invalidatedByUserId',
    'invalidationReason',
  ])
  if (!nullable) return undefined
  const invalidatedAtVersion = nullableNum(value.invalidatedAtVersion)
  if (invalidatedAtVersion === undefined) return undefined
  return { ...core, ...nullable, invalidatedAtVersion }
}

type EventCore = Pick<
  EditApprovalEvent,
  'eventId' | 'flowVersion' | 'stage' | 'action' | 'outcome' | 'actorUserId' | 'createdAt'
>

function parseEventCore(value: Rec): EventCore | undefined {
  const eventId = str(value.eventId)
  const flowVersion = num(value.flowVersion)
  const stage = oneOf(value.stage, ['flow', 'screenshots', 'sample', 'final'] as const)
  const action = oneOf(value.action, ['create', 'rechoose', 'revise', 'approve', 'reject', 'revoke'] as const)
  const outcome = oneOf(value.outcome, ['recorded', 'approved', 'rejected', 'revoked'] as const)
  const actorUserId = str(value.actorUserId)
  const createdAt = str(value.createdAt)
  if (!eventId || flowVersion === undefined || !stage || !action || !outcome || !actorUserId || !createdAt) {
    return undefined
  }
  return { eventId, flowVersion, stage, action, outcome, actorUserId, createdAt }
}

function parseEvent(value: unknown): EditApprovalEvent | undefined {
  if (!isRecord(value)) return undefined
  const core = parseEventCore(value)
  if (!core) return undefined
  const nullable = pickNullableStrings(value, ['reason', 'snapshotDigest', 'sampleRenderId', 'finalRenderId'])
  if (!nullable) return undefined
  if (!isRecord(value.detail)) return undefined
  return { ...core, ...nullable, detail: value.detail }
}

type SnapshotCore = Pick<
  EditScreenshotSnapshot,
  'formatVersion' | 'mode' | 'approvedVersion' | 'lockedAt' | 'actorUserId' | 'digest'
>

function parseSnapshotCore(value: Rec): SnapshotCore | undefined {
  const mode = oneOf(value.mode, MODES)
  const formatVersion = num(value.formatVersion)
  const approvedVersion = num(value.approvedVersion)
  const lockedAt = str(value.lockedAt)
  const actorUserId = str(value.actorUserId)
  const digest = str(value.digest)
  if (
    !mode ||
    formatVersion === undefined ||
    approvedVersion === undefined ||
    !lockedAt ||
    !actorUserId ||
    !digest
  ) {
    return undefined
  }
  return { formatVersion, mode, approvedVersion, lockedAt, actorUserId, digest }
}

function parseSnapshotLayout(value: unknown): EditLayoutCandidate | null | undefined {
  if (value === null) return null
  return isRecord(value) ? parseLayoutCandidate(value) : undefined
}

export function parseSnapshot(value: unknown): EditScreenshotSnapshot | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const core = parseSnapshotCore(value)
  if (!core) return undefined
  const binding = parseBinding(value.binding)
  if (!binding) return undefined
  const timeline = parseTimeline(value.timeline)
  if (!timeline) return undefined
  const sampleRange = parseSampleRange(value.sampleRange)
  if (!sampleRange) return undefined
  const layout = parseSnapshotLayout(value.layout)
  if (layout === undefined) return undefined
  const frames: EditFrameCandidate[] | undefined = parseArray(value.frames, parseFrameCandidate)
  if (!frames) return undefined
  return { ...core, binding, timeline, sampleRange, layout, frames }
}

export function parseSummary(value: unknown): EditApprovalSummary | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, [
    'editId',
    'title',
    'animationSnapshotId',
    'animationSnapshotDigest',
    'animationTitle',
    'proposalId',
    'proposalBindingKey',
    'proposalTitle',
    'createdAt',
    'updatedAt',
    'createdByUserId',
    'updatedByUserId',
  ])
  const version = num(value.version)
  const proposalRevision = num(value.proposalRevision)
  const stage = oneOf(value.stage, STAGES)
  const screenshotMode = oneOf(value.screenshotMode, MODES)
  const nullable = pickNullableStrings(value, ['sampleOutputSha256', 'finalOutputSha256', 'finalRenderId'])
  if (
    !strings ||
    version === undefined ||
    proposalRevision === undefined ||
    !stage ||
    !screenshotMode ||
    !nullable
  ) {
    return undefined
  }
  return { ...strings, version, proposalRevision, stage, screenshotMode, ...nullable }
}

export { parseApproval, parseEvent }
