import type {
  ContractKind,
  MediaVersion,
  ObservedDisplay,
  PlayerCandidate,
  RationalInput,
} from './positioning.ts'

export type SampleKey = 'cfr24' | 'cfr25' | 'vfr'

export type ObservationMode = 'frame-pixels' | 'test-double' | 'none'

export const PREVIEW_SCENARIOS = [
  'cfr24-display-zero',
  'cfr24-boundary-one',
  'output-history',
  'fallback-detail',
  'unconfirmed',
  'version-mismatch',
  'frame-mismatch',
  'stale-revision',
  'busy',
  'out-of-range',
  'contract-loss',
  'image-unavailable',
  'task-paused',
  'realtime',
  'gap',
  'last-frame-unknown',
  'unknown-version',
  'sending',
] as const

export type PreviewScenario = (typeof PREVIEW_SCENARIOS)[number]

export interface FramePlayerConfig {
  versions: MediaVersion[]
  candidates: PlayerCandidate[]
  projectRevision: number
  currentStage: 'sample' | 'final'
  initialEntry: 'main' | 'output'
  initialOutputId: string | null
  sampleRequestSeconds: RationalInput | null
  observationMode: ObservationMode
  injectedReadbackSeconds: RationalInput | null
  injectedObservedDisplay: ObservedDisplay | null
  testDoubleVersionId: string | null
  contract: ContractKind
  imageInputAvailable: boolean
  busy: boolean
  sending: boolean
  taskPaused: boolean
  scenario: PreviewScenario
}

export function parsePreviewScenario(value: string | undefined): PreviewScenario {
  return PREVIEW_SCENARIOS.find((scenario) => scenario === value) ?? 'cfr24-display-zero'
}
