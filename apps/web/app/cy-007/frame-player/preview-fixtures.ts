import type {
  MediaVersion,
  ObservedDisplay,
  PlayerCandidate,
  RationalInput,
  VersionMapping,
} from './positioning.ts'
import type { FramePlayerConfig, ObservationMode, PreviewScenario, SampleKey } from './preview-types.ts'

function mappingOf(
  originalPts: number[],
  endPts: number,
  startPts = 0,
  extra: Partial<VersionMapping> = {},
): VersionMapping {
  return {
    timeBase: { num: 1, den: 12000 },
    editList: { mediaTime: startPts, segmentDurationTicks: endPts - startPts },
    originalPts,
    endPts,
    reliableEndKnown: true,
    proxyMapping: { mappedToSameVersion: true },
    proxyMappingKnown: true,
    ...extra,
  }
}

const CFR24_FIXTURE_PTS = [
  0, 42, 83, 125, 167, 208, 250, 292, 333, 375, 417, 458, 500, 542, 583, 625, 667, 708, 750, 792, 833, 875,
  917, 958,
]

// 合成 WebM 的时间基为 1/1000，24 fps 帧起点按容器精度四舍五入；映射必须反映实际文件。
const CFR24_FIXTURE_MAPPING = mappingOf(CFR24_FIXTURE_PTS, 1000, 0, {
  timeBase: { num: 1, den: 1000 },
})

export const CFR24_EXACT_MAPPING = mappingOf(
  Array.from({ length: 24 }, (_, index) => index * 500),
  12000,
)

const CFR25_MAPPING = mappingOf(
  Array.from({ length: 50 }, (_, index) => index * 480),
  24000,
)

const VFR_MAPPING = mappingOf([500, 540, 620, 650], 710, 500, {
  timeBase: { num: 1, den: 1000 },
})

const MAPPINGS: Record<SampleKey, VersionMapping> = {
  cfr24: CFR24_FIXTURE_MAPPING,
  cfr25: CFR25_MAPPING,
  vfr: VFR_MAPPING,
}

export const SOURCE_BY_KIND: Record<MediaVersion['kind'], string> = {
  material: '/cy-007/fixtures/raw-v1.webm',
  sample: '/cy-007/fixtures/sample-sub-v1.webm',
  final: '/cy-007/fixtures/final-v1.webm',
  output: '/cy-007/fixtures/output-history-v1.webm',
}

const DETAIL_LAST_SOURCE = '/cy-007/fixtures/detail-last-cfr24-v1.webm'

interface VersionSpec {
  sample: SampleKey
  kind: MediaVersion['kind']
  suffix: string
  markerSuffix: string
  revision: number
  mapping: VersionMapping
}

function versionOf(spec: VersionSpec): MediaVersion {
  const prefix = spec.sample.toUpperCase()
  return {
    id: `${spec.sample}-${spec.suffix}-v1`,
    kind: spec.kind,
    filename: `${spec.suffix}-${spec.sample}-v1.webm`,
    revision: spec.revision,
    marker: `${prefix}-${spec.markerSuffix}`,
    source: SOURCE_BY_KIND[spec.kind],
    mapping: spec.mapping,
  }
}

function buildVersions(sample: SampleKey, revision: number, mapping: VersionMapping = MAPPINGS[sample]) {
  const common = { sample, revision, mapping }
  const raw = versionOf({ ...common, kind: 'material', suffix: 'raw', markerSuffix: 'RAW' })
  const sampleVersion = versionOf({ ...common, kind: 'sample', suffix: 'sample', markerSuffix: 'SAMPLE' })
  const finalVersion = versionOf({ ...common, kind: 'final', suffix: 'final', markerSuffix: 'FINAL' })
  const outputVersion = versionOf({ ...common, kind: 'output', suffix: 'output', markerSuffix: 'OUT1' })
  const versions = [raw, sampleVersion, finalVersion, outputVersion]
  const candidates: PlayerCandidate[] = [
    { version: raw, slot: 'library', order: 0 },
    { version: sampleVersion, slot: 'main', order: 1 },
    { version: finalVersion, slot: 'main', order: 2 },
    { version: outputVersion, slot: 'output', order: 3 },
  ]
  return { versions, candidates, raw, sampleVersion, finalVersion, outputVersion }
}

function baseConfig(sample: SampleKey = 'cfr24', revision = 7, mapping?: VersionMapping): FramePlayerConfig {
  const built = buildVersions(sample, revision, mapping)
  return {
    versions: built.versions,
    candidates: built.candidates,
    projectRevision: revision,
    currentStage: 'sample',
    initialEntry: 'main',
    initialOutputId: null,
    sampleRequestSeconds: null,
    observationMode: 'frame-pixels',
    injectedReadbackSeconds: null,
    injectedObservedDisplay: null,
    testDoubleVersionId: null,
    contract: 'exact',
    imageInputAvailable: true,
    busy: false,
    sending: false,
    taskPaused: false,
    scenario: 'cfr24-display-zero',
  }
}

export function realScenario(
  scenario: PreviewScenario,
  overrides: Partial<FramePlayerConfig> = {},
): FramePlayerConfig {
  return {
    ...baseConfig('cfr24'),
    scenario,
    sampleRequestSeconds: '1/24',
    observationMode: 'frame-pixels',
    ...overrides,
  }
}

export function doubleScenario(
  scenario: PreviewScenario,
  injected: {
    readbackSeconds: RationalInput
    observedDisplay: ObservedDisplay | null
  },
  overrides: Partial<FramePlayerConfig> = {},
): FramePlayerConfig {
  const base = baseConfig('cfr24', 7, CFR24_EXACT_MAPPING)
  const candidates = overrides.candidates ?? base.candidates
  const sampleCandidate = candidates.find(
    (candidate) => candidate.slot === 'main' && candidate.version.kind === 'sample',
  )
  return {
    ...base,
    scenario,
    sampleRequestSeconds: '1/24',
    observationMode: 'test-double',
    injectedReadbackSeconds: injected.readbackSeconds,
    injectedObservedDisplay: injected.observedDisplay,
    ...overrides,
    testDoubleVersionId: sampleCandidate?.version.id ?? null,
  }
}

export function mismatchedSourceConfig(marker: string, source: string): FramePlayerConfig {
  const built = buildVersions('cfr24', 7)
  const sampleVersion: MediaVersion = {
    ...built.sampleVersion,
    marker,
    source,
  }
  return realScenario('version-mismatch', {
    versions: built.versions.map((version) => (version.kind === 'sample' ? sampleVersion : version)),
    candidates: built.candidates.map((candidate) =>
      candidate.slot === 'main' && candidate.version.kind === 'sample'
        ? { ...candidate, version: sampleVersion }
        : candidate,
    ),
  })
}

export function fallbackDetailConfig(): FramePlayerConfig {
  const built = buildVersions('cfr24', 7)
  const detailOld: MediaVersion = {
    ...built.finalVersion,
    id: 'cfr24-detail-old',
    filename: 'detail-old-cfr24-v1.webm',
    marker: 'CFR24-DETAIL-OLD',
  }
  const detailLast: MediaVersion = {
    ...built.outputVersion,
    id: 'cfr24-detail-last',
    filename: 'detail-last-cfr24-v1.webm',
    marker: 'CFR24-DETAIL-LAST',
    source: DETAIL_LAST_SOURCE,
  }
  const detailRaw: MediaVersion = {
    ...built.raw,
    id: 'cfr24-detail-raw',
    filename: 'detail-raw-cfr24-v1.webm',
    marker: 'CFR24-DETAIL-RAW',
  }
  const candidates: PlayerCandidate[] = [
    { version: built.raw, slot: 'library', order: 0 },
    { version: detailOld, slot: 'detail', order: 4 },
    { version: detailLast, slot: 'detail', order: 5 },
    { version: detailRaw, slot: 'detail', order: 6 },
  ]
  return realScenario('fallback-detail', {
    versions: [...built.versions, detailOld, detailLast, detailRaw],
    candidates,
  })
}

export function specialMappingScenario(
  scenario: PreviewScenario,
  marker: string,
  mapping: VersionMapping,
  requestSeconds: RationalInput,
  readbackSeconds: RationalInput,
): FramePlayerConfig {
  const base = baseConfig('cfr24', 7, CFR24_EXACT_MAPPING)
  const sampleCandidate = base.candidates.find(
    (candidate) => candidate.slot === 'main' && candidate.version.kind === 'sample',
  )!
  const sampleVersion: MediaVersion = {
    ...sampleCandidate.version,
    id: `${scenario}-sample-v1`,
    filename: `${scenario}-sample-v1.webm`,
    marker,
    mapping,
  }
  const candidates: PlayerCandidate[] = base.candidates.map((candidate) =>
    candidate.slot === 'main' && candidate.version.kind === 'sample'
      ? { ...candidate, version: sampleVersion }
      : candidate,
  )
  const observationMode: ObservationMode = 'test-double'
  return doubleScenario(
    scenario,
    {
      readbackSeconds,
      observedDisplay: { versionMarker: marker, frameLabel: '0', source: 'test-double' },
    },
    {
      versions: base.versions.map((version) => (version.kind === 'sample' ? sampleVersion : version)),
      candidates,
      sampleRequestSeconds: requestSeconds,
      observationMode,
    },
  )
}
