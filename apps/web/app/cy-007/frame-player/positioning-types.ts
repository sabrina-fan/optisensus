export interface TimeBase {
  num: number
  den: number
}

export interface PresentationGap {
  startPts: number
  endPts: number
}

export interface VersionMapping {
  timeBase: TimeBase
  editList: { mediaTime: number; segmentDurationTicks: number } | null
  originalPts: number[]
  endPts: number | null
  reliableEndKnown: boolean
  proxyMapping: { mappedToSameVersion: boolean } | null
  proxyMappingKnown: boolean
  presentationGaps?: PresentationGap[]
  burnedLabels?: string[]
}

export type MediaKind = 'material' | 'sample' | 'final' | 'output'

export interface MediaVersion {
  id: string
  kind: MediaKind
  filename: string
  revision: number
  marker: string
  source: string
  mapping: VersionMapping
}

type PlayerSlot = 'main' | 'detail' | 'output' | 'library'

export interface PlayerCandidate {
  version: MediaVersion
  slot: PlayerSlot
  order: number
}

export type ContractKind = 'exact' | 'mp-003-0.1.0'

export interface ObservedDisplay {
  versionMarker: string
  frameLabel: string
  source?: 'frame-pixels' | 'test-double'
  presentedMediaTimeSeconds?: string
}

export type MappingFailureCode =
  | 'mapping-invalid'
  | 'last-frame-unknown'
  | 'backwards'
  | 'gap'
  | 'out-of-range'
  | 'invalid-time'

export type PositionFailureCode =
  | MappingFailureCode
  | 'display-unconfirmed'
  | 'version-mismatch'
  | 'frame-mismatch'
  | 'contract-loss'
  | 'version-unknown'

export interface Fail<T extends string> {
  ok: false
  code: T
  reason: string
  userPrompt: string
}

export type FrameLookupResult = FrameHit | Fail<MappingFailureCode>

export interface FrameHit {
  ok: true
  frameIndex: number
  framePts: number
  originalPts: number
  timeBase: TimeBase
  displayIntervalMs: [string, string]
  normalizedMs: string
  burnedLabel: string
  neighborToleranceMs: 0
}

export type SelectionFailureCode = 'version-unknown' | 'revision-stale' | 'output-not-found'

export type SelectionResult =
  | {
      ok: true
      version: MediaVersion
      reason: 'stage-match' | 'details-last' | 'output-click'
    }
  | Fail<SelectionFailureCode>

export interface SelectVersionInput {
  entry: 'main' | 'output'
  currentStage: 'sample' | 'final'
  projectRevision: number
  candidates: PlayerCandidate[]
  clickedOutputId?: string | null
}

export interface ResolvePositionInput {
  version: MediaVersion
  requestedSeconds: RationalInput | null
  readbackSeconds: RationalInput | null
  observed: ObservedDisplay | null
  contract?: ContractKind
}

export interface ExactPosition {
  requestedSeconds: string | null
  requestedMs: string | null
  readbackSeconds: string
  readbackMs: string
  presentedMediaTimeSeconds: string | null
  presentedMediaTimeMs: string | null
  normalizedMs: string
  frameIndex: number
  framePts: number
  originalPts: number
  timeBase: TimeBase
  displayIntervalMs: [string, string]
  burnedLabel: string
  versionMarker: string
  legacyTimeMs: number | null
  losslessForLegacyTimeMs: boolean
}

export interface PositionSuccess {
  ok: true
  versionId: string
  filename: string
  kind: MediaKind
  revision: number
  marker: string
  frameIndex: number
  framePts: number
  originalPts: number
  timeBase: TimeBase
  displayIntervalMs: [string, string]
  burnedLabel: string
  requestedFrameIndex: number | null
  usedReadback: true
  savedPlayerSeconds: string
  attachmentLabel: string
  warnings: string[]
  exactPosition: ExactPosition
  contract: ContractKind
  observed: ObservedDisplay
}

export type PositionResult = PositionSuccess | Fail<PositionFailureCode>

export type GateBlocker =
  | 'media-loading'
  | 'no-dimensions'
  | 'locating'
  | SelectionFailureCode
  | 'display-unconfirmed'
  | 'image-input-unavailable'
  | 'busy'
  | 'sending'
  | 'task-paused'

export interface AttachGateInput {
  mediaLoaded: boolean
  width: number | null
  height: number | null
  locating: boolean
  selection: SelectionResult | null
  displayConfirmed: boolean
  displayPrompt?: string | null
  imageInputAvailable: boolean
  busy: boolean
  sending: boolean
  taskPaused: boolean
}

export interface AttachGateResult {
  enabled: boolean
  waiting: boolean
  prompt: string | null
  blockers: GateBlocker[]
}

export interface AttachEvidence {
  versionId: string
  filename: string
  kind: MediaKind
  revision: number
  marker: string
  frameIndex: number
  framePts: number
  originalPts: number
  timeBase: TimeBase
  displayIntervalMs: [string, string]
  requestedSeconds: string | null
  readbackSeconds: string
  readbackMs: string
  savedPlayerSeconds: string
  attachmentLabel: string
  materialVersion: string
  actualFrameTime: string
  observationSource: string
  image: string
  usage: string
  evidenceKind: '模拟'
  imageStatus: '未涉及'
  usageStatus: '未涉及'
  unknowns: string[]
  status: string
  simulated: true
}

export type RationalInput = string | number

export interface Rational {
  n: bigint
  d: bigint
}
