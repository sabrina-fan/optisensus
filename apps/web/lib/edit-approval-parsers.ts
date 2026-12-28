import type {
  EditApprovalCheckpoint,
  EditApprovalDetail,
  EditApprovalOptions,
  EditApprovalSummary,
  EditCheckpointSelection,
  EditResumeSummary,
} from './edit-approval-types.ts'
import {
  MODES,
  bool,
  completeFields,
  isRecord,
  nullableStr,
  num,
  oneOf,
  parseArray,
  parseSampleRange,
  parseTimeline,
  pickNullableStrings,
  pickNumbers,
  pickStrings,
  nullableNum,
  str,
  type Rec,
} from './edit-approval-parser-primitives.ts'
import {
  parseBinding,
  parseCandidate,
  parseFrameCandidate,
  parseOriginalBinding,
} from './edit-approval-parser-candidates.ts'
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
  const rawBinding = isRecord(value.binding) ? value.binding.original : undefined
  const original = rawBinding === undefined ? undefined : parseOriginalBinding(rawBinding)
  if (!summary || !binding || !timeline || !sampleRange || (rawBinding !== undefined && !original))
    return undefined
  return { ...summary, binding: original ? { ...binding, original } : binding, timeline, sampleRange }
}

function displayChoice(value: unknown) {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['slot', 'name', 'reason'] as const)
  const numbers = pickNumbers(value, ['frame', 'fps', 'start', 'end'] as const)
  return strings && numbers ? { ...strings, ...numbers } : undefined
}
function parseDetailCandidates(value: Rec) {
  const candidates = parseArray(value.candidates, parseCandidate)
  const referenceFrames = parseArray(value.referenceFrames, parseFrameCandidate)
  const counts = pickNumbers(value, ['referenceFrameCount', 'layoutRound', 'seenCount'] as const)
  if (!candidates || !referenceFrames || !counts) return undefined
  const displayFrames = parseArray(value.displayFrames, displayChoice)
  return { candidates, referenceFrames, ...counts, ...(displayFrames ? { displayFrames } : {}) }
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

function parseCheckpointSelection(value: unknown): EditCheckpointSelection | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const result: EditCheckpointSelection = {}
  if (value.slot !== undefined) {
    const slot = oneOf(value.slot, ['A', 'B', 'C'] as const)
    if (!slot) return undefined
    result.slot = slot
  }
  if (value.frameIndices !== undefined) {
    if (
      !Array.isArray(value.frameIndices) ||
      !value.frameIndices.every(
        (entry) => typeof entry === 'number' && Number.isSafeInteger(entry) && entry >= 0,
      )
    ) {
      return undefined
    }
    result.frameIndices = [...(value.frameIndices as number[])]
  }
  if (result.slot === undefined && result.frameIndices === undefined) return undefined
  return result
}

function parseSelectionField(value: unknown): EditCheckpointSelection | null | undefined {
  return value === undefined ? null : parseCheckpointSelection(value)
}

function parseCheckpoint(value: unknown): EditApprovalCheckpoint | null | undefined {
  if (value === null || value === undefined) return null
  if (!isRecord(value)) return undefined
  const fields = completeFields({
    strings: pickStrings(value, ['checkpointId', 'createdByUserId', 'createdAt']),
    numbers: pickNumbers(value, ['flowVersion', 'resumeCount']),
    stage: oneOf(value.stage, ['screenshots', 'sample', 'final'] as const),
    targetStage: oneOf(value.targetStage, ['screenshots', 'sample', 'final'] as const),
    status: oneOf(value.status, ['active', 'consumed', 'superseded'] as const),
    selection: parseSelectionField(value.selection),
    consumed: pickNullableStrings(value, ['consumedByUserId', 'consumedAt']),
    consumedFlowVersion: nullableNum(value.consumedFlowVersion),
  })
  if (!fields) return undefined
  return {
    ...fields.strings,
    ...fields.numbers,
    stage: fields.stage,
    targetStage: fields.targetStage,
    selection: fields.selection,
    status: fields.status,
    ...fields.consumed,
    consumedFlowVersion: fields.consumedFlowVersion,
  }
}

type PauseStateFields = {
  paused?: boolean
  checkpoint?: EditApprovalCheckpoint | null
}

function parsePauseState(value: Rec): PauseStateFields | undefined {
  const result: PauseStateFields = {}
  if (value.paused !== undefined) {
    const paused = bool(value.paused)
    if (paused === undefined) return undefined
    result.paused = paused
  }
  if (value.checkpoint !== undefined) {
    const checkpoint = parseCheckpoint(value.checkpoint)
    if (checkpoint === undefined) return undefined
    result.checkpoint = checkpoint
  }
  return result
}

function parseDetail(value: unknown): EditApprovalDetail | undefined {
  if (!isRecord(value)) return undefined
  const base = parseDetailBase(value)
  const candidates = parseDetailCandidates(value)
  const history = parseDetailHistory(value)
  const pause = parsePauseState(value)
  if (!base || !candidates || !history || !pause) return undefined
  const editor = base.binding.original?.version === 2
  for (const artifact of [history.sample, history.final]) {
    if (artifact && (artifact.subtitleSrt !== undefined) !== editor) return undefined
  }
  return { ...base, ...candidates, ...history, ...pause }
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

export function parseEditApprovalResumeSummary(value: unknown): EditResumeSummary | undefined {
  if (!isRecord(value)) return undefined
  const checkpointId = str(value.checkpointId)
  const targetStage = oneOf(value.targetStage, ['screenshots', 'sample', 'final'] as const)
  const performedSteps = parseArray(value.performedSteps, (entry) =>
    oneOf(entry, ['screenshots', 'sample', 'final'] as const),
  )
  const idempotent = bool(value.idempotent)
  const renderedCount = num(value.renderedCount)
  const flowVersion = num(value.flowVersion)
  if (
    !checkpointId ||
    !targetStage ||
    !performedSteps ||
    idempotent === undefined ||
    renderedCount === undefined ||
    flowVersion === undefined
  ) {
    return undefined
  }
  return { checkpointId, targetStage, performedSteps, idempotent, renderedCount, flowVersion }
}
