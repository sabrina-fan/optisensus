import type { EditApprovalDetail, EditApprovalOptions, EditApprovalSummary } from './edit-approval-types.ts'
import {
  MODES,
  bool,
  isRecord,
  nullableStr,
  num,
  oneOf,
  parseArray,
  parseSampleRange,
  parseTimeline,
  pickNumbers,
  pickStrings,
  str,
  type Rec,
} from './edit-approval-parser-primitives.ts'
import { parseBinding, parseCandidate, parseFrameCandidate } from './edit-approval-parser-candidates.ts'
import {
  parseApproval,
  parseArtifact,
  parseEvent,
  parseSnapshot,
  parseSummary,
} from './edit-approval-parser-records.ts'

function parseDetailBase(value: Rec) {
  const summary = parseSummary(value)
  const binding = parseBinding(value.binding)
  const timeline = parseTimeline(value.timeline)
  const sampleRange = parseSampleRange(value.sampleRange)
  if (!summary || !binding || !timeline || !sampleRange) return undefined
  return { ...summary, binding, timeline, sampleRange }
}

function parseDetailCandidates(value: Rec) {
  const candidates = parseArray(value.candidates, parseCandidate)
  const referenceFrames = parseArray(value.referenceFrames, parseFrameCandidate)
  const counts = pickNumbers(value, ['referenceFrameCount', 'layoutRound', 'seenCount'] as const)
  if (!candidates || !referenceFrames || !counts) return undefined
  return { candidates, referenceFrames, ...counts }
}

function parseDetailHistory(value: Rec) {
  const screenshotSnapshot = parseSnapshot(value.screenshotSnapshot)
  const approvals = parseArray(value.approvals, parseApproval)
  const sample = parseArtifact(value.sample)
  const final = parseArtifact(value.final)
  const events = parseArray(value.events, parseEvent)
  if (
    screenshotSnapshot === undefined ||
    !approvals ||
    sample === undefined ||
    final === undefined ||
    !events
  ) {
    return undefined
  }
  return { screenshotSnapshot, approvals, sample, final, events }
}

function parseDetail(value: unknown): EditApprovalDetail | undefined {
  if (!isRecord(value)) return undefined
  const base = parseDetailBase(value)
  const candidates = parseDetailCandidates(value)
  const history = parseDetailHistory(value)
  if (!base || !candidates || !history) return undefined
  return { ...base, ...candidates, ...history }
}

function parseSnapshotOption(value: unknown): EditApprovalOptions['snapshots'][number] | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['animationSnapshotId', 'title', 'snapshotDigest', 'createdAt'])
  const timeline = parseTimeline(value.timeline)
  return strings && timeline ? { ...strings, timeline } : undefined
}

function parseProposalOption(value: unknown): EditApprovalOptions['proposals'][number] | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['proposalId', 'title', 'layoutKey', 'bindingKey', 'createdAt'])
  const kind = oneOf(value.kind, MODES)
  const revision = num(value.revision)
  const analysisId = nullableStr(value.analysisId)
  const matchesCurrentSource = bool(value.matchesCurrentSource)
  const isActive = bool(value.isActive)
  if (
    !strings ||
    !kind ||
    revision === undefined ||
    analysisId === undefined ||
    matchesCurrentSource === undefined ||
    isActive === undefined
  ) {
    return undefined
  }
  return { ...strings, kind, revision, analysisId, matchesCurrentSource, isActive }
}

function parseOptionsState(value: unknown): EditApprovalOptions['state'] | undefined {
  if (!isRecord(value)) return undefined
  const kind = oneOf(value.kind, ['no-reference', 'reference'] as const)
  const bindingKey = str(value.bindingKey)
  const activeProposalId = nullableStr(value.activeProposalId)
  if (!kind || !bindingKey || activeProposalId === undefined) return undefined
  return { kind, bindingKey, activeProposalId }
}

export function parseEditApprovalOptionsPayload(payload: unknown): EditApprovalOptions | undefined {
  if (!isRecord(payload) || payload.status !== 'ok' || !isRecord(payload.options)) return undefined
  const raw = payload.options
  const snapshots = parseArray(raw.snapshots, parseSnapshotOption)
  const proposals = parseArray(raw.proposals, parseProposalOption)
  const state = parseOptionsState(raw.state)
  if (!snapshots || !proposals || !state) return undefined
  return { snapshots, proposals, state }
}

export function parseEditApprovalFlowListPayload(payload: unknown): EditApprovalSummary[] | undefined {
  if (!isRecord(payload) || payload.status !== 'ok') return undefined
  return parseArray(payload.edits, parseSummary)
}

export function parseEditApprovalDetailPayload(
  payload: unknown,
  status = 'ok',
): EditApprovalDetail | undefined {
  if (!isRecord(payload) || payload.status !== status) return undefined
  return parseDetail(payload.edit)
}
