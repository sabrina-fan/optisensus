import assert from 'node:assert/strict'
import { evaluateAttachGate } from '../../app/cy-007/frame-player/attach-evidence.ts'
import type {
  AttachGateInput,
  AttachGateResult,
  MediaVersion,
  PlayerCandidate,
  SelectionResult,
  VersionMapping,
} from '../../app/cy-007/frame-player/positioning.ts'
import { lookupFrame } from '../../app/cy-007/frame-player/positioning.ts'
import { selectPlayerVersion } from '../../app/cy-007/frame-player/selection.ts'
import {
  lookupFrameByExactTime,
  type FrameOracleTable,
} from '../../../../tools/frame-baseline/frame-oracle.mts'

export function cfr24Mapping(): VersionMapping {
  return {
    timeBase: { num: 1, den: 12000 },
    editList: { mediaTime: 0, segmentDurationTicks: 12000 },
    originalPts: Array.from({ length: 24 }, (_, index) => index * 500),
    endPts: 12000,
    reliableEndKnown: true,
    proxyMapping: { mappedToSameVersion: true },
    proxyMappingKnown: true,
  }
}

export function cfr25Mapping(): VersionMapping {
  return {
    timeBase: { num: 1, den: 12000 },
    editList: { mediaTime: 0, segmentDurationTicks: 24000 },
    originalPts: Array.from({ length: 50 }, (_, index) => index * 480),
    endPts: 24000,
    reliableEndKnown: true,
    proxyMapping: { mappedToSameVersion: true },
    proxyMappingKnown: true,
  }
}

export function mappingFromOracle(table: FrameOracleTable): VersionMapping {
  return {
    timeBase: { ...table.timeBase },
    editList: table.editList ? { ...table.editList } : null,
    originalPts: [...table.originalPts],
    endPts: table.endPts,
    reliableEndKnown: table.reliableEndKnown,
    proxyMapping: table.proxyMapping ? { mappedToSameVersion: table.proxyMapping.mappedToSameVersion } : null,
    proxyMappingKnown: table.proxyMappingKnown,
    burnedLabels: table.frames.map((frame) => frame.burnedLabel),
  }
}

export interface VersionSpec {
  id: string
  kind: MediaVersion['kind']
  filename: string
  marker: string
  mapping?: VersionMapping
  revision?: number
}

export function version(spec: VersionSpec): MediaVersion {
  return {
    id: spec.id,
    kind: spec.kind,
    filename: spec.filename,
    marker: spec.marker,
    revision: spec.revision ?? 7,
    source: `/fixtures/${spec.filename}`,
    mapping: spec.mapping ?? cfr24Mapping(),
  }
}

export const sampleV1 = version({
  id: 'cfr24-sample-v1',
  kind: 'sample',
  filename: 'sample-cfr24-v1.webm',
  marker: 'CFR24-SAMPLE',
})

export const cfr25Sample = version({
  id: 'cfr25-sample-v1',
  kind: 'sample',
  filename: 'sample-cfr25-v1.webm',
  marker: 'CFR25-SAMPLE',
  mapping: cfr25Mapping(),
})

export function assertMatchesOracle(
  table: FrameOracleTable,
  points: readonly { ms: string; raw?: boolean }[],
): void {
  const mapping = mappingFromOracle(table)
  for (const point of points) {
    const expected = lookupFrameByExactTime(
      table,
      point.ms,
      point.raw === undefined ? undefined : { rawSourceClock: point.raw },
    )
    const actual = lookupFrame(
      mapping,
      point.ms,
      point.raw === undefined ? undefined : { rawSourceClock: point.raw },
    )
    assert.equal(actual.ok, expected.ok, `${table.name} ${point.ms}`)
    if (actual.ok && expected.ok) {
      assert.equal(actual.frameIndex, expected.frameIndex, `${table.name} ${point.ms}`)
      assert.equal(actual.burnedLabel, expected.burnedLabel, `${table.name} ${point.ms}`)
      assert.deepEqual(actual.displayIntervalMs, expected.displayIntervalMs, `${table.name} ${point.ms}`)
      assert.equal(actual.neighborToleranceMs, 0)
    }
  }
}

export function select(input: {
  entry?: 'main' | 'output'
  currentStage: 'sample' | 'final'
  projectRevision: number
  candidates: PlayerCandidate[]
  clickedOutputId?: string | null
}): SelectionResult {
  return selectPlayerVersion({
    entry: input.entry ?? 'main',
    currentStage: input.currentStage,
    projectRevision: input.projectRevision,
    candidates: input.candidates,
    clickedOutputId: input.clickedOutputId ?? null,
  })
}

export const okSelection: SelectionResult = {
  ok: true,
  version: sampleV1,
  reason: 'stage-match',
}

const GATE_DEFAULTS: AttachGateInput = {
  mediaLoaded: true,
  width: 640,
  height: 360,
  locating: false,
  selection: okSelection,
  displayConfirmed: true,
  displayPrompt: null,
  imageInputAvailable: true,
  busy: false,
  sending: false,
  taskPaused: false,
}

export function gate(overrides: Partial<AttachGateInput> = {}): AttachGateResult {
  return evaluateAttachGate({ ...GATE_DEFAULTS, ...overrides })
}
