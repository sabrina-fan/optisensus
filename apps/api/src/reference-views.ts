import { previewDurationSeconds } from './mp-003-preview.js'
import { formatRational } from './remake-rational.js'
import { analysisMatchesState, proposalMatchesState } from './reference-proposals/policy.js'
import type {
  ProposalRecord,
  ReferenceAnalysisRecord,
  ReferenceFrame,
  ReferenceFrameSummary,
  ReferencePlayback,
  ReferenceState,
} from './reference-proposals/types.js'

export type FramePlaybacks = ReadonlyMap<number, ReferencePlayback>

export function frameSummaryOf(frame: ReferenceFrame): ReferenceFrameSummary {
  return {
    index: frame.index,
    fraction: frame.fraction,
    requestedSeconds: frame.requestedSeconds,
    pointSeconds: frame.pointSeconds,
    actualSeconds: frame.actualSeconds,
    ...(frame.frameInterval === undefined
      ? {}
      : { frameInterval: frame.frameInterval, frameIndex: frame.frameIndex }),
    versionId: frame.versionId,
    fileName: frame.fileName,
    output: {
      sha256: frame.output.sha256,
      byteSize: frame.output.byteSize,
      contentType: frame.output.contentType,
      width: frame.output.width,
      height: frame.output.height,
    },
  }
}

function stateView(state: ReferenceState): Record<string, unknown> {
  return {
    kind: state.kind,
    bindingKey: state.bindingKey,
    activeProposalId: state.activeProposalId,
    detail: state.detail,
    updatedByUserId: state.updatedByUserId || null,
    updatedAt: state.updatedAt || null,
  }
}

function probeView(record: ReferenceAnalysisRecord): Record<string, unknown> {
  const probe = record.probe
  const duration = previewDurationSeconds(probe)
  return {
    width: probe.width,
    height: probe.height,
    rotation: probe.rotation,
    durationSeconds: duration === undefined ? '0' : formatRational(duration),
    frameRate: `${probe.frameRateNumerator}/${probe.frameRateDenominator}`,
    hasAudio: probe.hasAudio,
    videoCodec: probe.videoCodec,
    ...(probe.audioCodec === undefined ? {} : { audioCodec: probe.audioCodec }),
    formatName: probe.formatName,
    endConfirmed: probe.endConfirmed,
  }
}

function frameView(frame: ReferenceFrame, playbacks: FramePlaybacks): Record<string, unknown> {
  const playback = playbacks.get(frame.index)
  return {
    index: frame.index,
    fraction: frame.fraction,
    requestedSeconds: frame.requestedSeconds,
    pointSeconds: frame.pointSeconds,
    actualSeconds: frame.actualSeconds,
    ...(frame.frameInterval === undefined
      ? {}
      : { frameInterval: frame.frameInterval, frameIndex: frame.frameIndex }),
    versionId: frame.versionId,
    fileName: frame.fileName,
    output: {
      sha256: frame.output.sha256,
      byteSize: frame.output.byteSize,
      contentType: frame.output.contentType,
      objectVersion: frame.output.objectVersion,
      sourceObjectVersion: frame.output.sourceObjectVersion,
      width: frame.output.width,
      height: frame.output.height,
    },
    ...(playback === undefined ? {} : { playback }),
  }
}

export function analysisDetailView(
  record: ReferenceAnalysisRecord,
  state: ReferenceState,
  playbacks: FramePlaybacks,
): Record<string, unknown> {
  return {
    analysisId: record.id,
    requestKey: record.requestKey,
    source: record.source,
    interval: record.interval,
    probe: probeView(record),
    frameCount: record.frames.length,
    frames: record.frames.map((frame) => frameView(frame, playbacks)),
    matchesCurrentSource: analysisMatchesState(record, state),
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
  }
}

function analysisSummaryView(
  record: ReferenceAnalysisRecord,
  state: ReferenceState,
): Record<string, unknown> {
  return {
    analysisId: record.id,
    source: record.source,
    interval: record.interval,
    frameCount: record.frames.length,
    matchesCurrentSource: analysisMatchesState(record, state),
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
  }
}

export function proposalView(proposal: ProposalRecord, state: ReferenceState): Record<string, unknown> {
  const matches = proposalMatchesState(proposal, state)
  return {
    proposalId: proposal.id,
    kind: proposal.kind,
    analysisId: proposal.analysisId,
    requestKey: proposal.requestKey,
    profileKey: proposal.profileKey,
    source: proposal.source,
    invocation: proposal.invocation,
    content: proposal.content,
    originalContent: proposal.originalContent,
    history: proposal.history,
    revision: proposal.revision,
    editedByUserId: proposal.editedByUserId,
    createdByUserId: proposal.createdByUserId,
    createdAt: proposal.createdAt,
    updatedAt: proposal.updatedAt,
    matchesCurrentSource: matches,
    isActive: matches && state.activeProposalId === proposal.id,
  }
}

export function overviewView(input: {
  state: ReferenceState
  layouts: Record<string, unknown>[]
  analyses: ReferenceAnalysisRecord[]
  proposals: ProposalRecord[]
}): Record<string, unknown> {
  return {
    state: stateView(input.state),
    layouts: input.layouts,
    analyses: input.analyses.map((analysis) => analysisSummaryView(analysis, input.state)),
    proposals: input.proposals.map((proposal) => proposalView(proposal, input.state)),
  }
}
