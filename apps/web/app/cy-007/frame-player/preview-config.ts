import {
  CFR24_EXACT_MAPPING,
  SOURCE_BY_KIND,
  doubleScenario,
  fallbackDetailConfig,
  mismatchedSourceConfig,
  realScenario,
  specialMappingScenario,
} from './preview-fixtures.ts'
import type { FramePlayerConfig, PreviewScenario } from './preview-types.ts'

function cfr24BoundaryOne(): FramePlayerConfig {
  return doubleScenario('cfr24-boundary-one', {
    readbackSeconds: '1/24',
    observedDisplay: { versionMarker: 'CFR24-SAMPLE', frameLabel: '1', source: 'test-double' },
  })
}

function frameMismatch(): FramePlayerConfig {
  return doubleScenario('frame-mismatch', {
    readbackSeconds: '0.041666',
    observedDisplay: { versionMarker: 'CFR24-SAMPLE', frameLabel: '1', source: 'test-double' },
  })
}

function gapScenario(): FramePlayerConfig {
  return specialMappingScenario(
    'gap',
    'CFR24-GAP',
    { ...CFR24_EXACT_MAPPING, presentationGaps: [{ startPts: 1000, endPts: 1500 }] },
    '0.1',
    '0.1',
  )
}

function lastFrameUnknownScenario(): FramePlayerConfig {
  return specialMappingScenario(
    'last-frame-unknown',
    'CFR24-NOEND',
    { ...CFR24_EXACT_MAPPING, endPts: null, reliableEndKnown: false },
    '0.5',
    '0.5',
  )
}

function unknownVersionScenario(): FramePlayerConfig {
  const config = realScenario('unknown-version')
  const rawCandidate = config.candidates.find((candidate) => candidate.slot === 'library')!
  return realScenario('unknown-version', { candidates: [rawCandidate] })
}

const SCENARIO_BUILDERS: Record<PreviewScenario, () => FramePlayerConfig> = {
  'cfr24-display-zero': () => realScenario('cfr24-display-zero'),
  'cfr24-boundary-one': cfr24BoundaryOne,
  'output-history': () =>
    realScenario('output-history', {
      initialEntry: 'output',
      initialOutputId: 'cfr24-output-v1',
    }),
  'fallback-detail': fallbackDetailConfig,
  unconfirmed: () => realScenario('unconfirmed', { observationMode: 'none' }),
  'version-mismatch': () => mismatchedSourceConfig('CFR24-SAMPLE', SOURCE_BY_KIND.material),
  'frame-mismatch': frameMismatch,
  'stale-revision': () => realScenario('stale-revision', { projectRevision: 8 }),
  busy: () => realScenario('busy', { busy: true }),
  sending: () => realScenario('sending', { sending: true }),
  'image-unavailable': () => realScenario('image-unavailable', { imageInputAvailable: false }),
  'task-paused': () => realScenario('task-paused', { taskPaused: true }),
  'out-of-range': () => realScenario('out-of-range', { sampleRequestSeconds: '1.5' }),
  'contract-loss': () => realScenario('contract-loss', { contract: 'mp-003-0.1.0' }),
  realtime: () => realScenario('realtime', { sampleRequestSeconds: '0.55' }),
  gap: gapScenario,
  'last-frame-unknown': lastFrameUnknownScenario,
  'unknown-version': unknownVersionScenario,
}

export function buildPreviewConfig(scenario: PreviewScenario = 'cfr24-display-zero'): FramePlayerConfig {
  return SCENARIO_BUILDERS[scenario]()
}
