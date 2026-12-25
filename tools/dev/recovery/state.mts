import { IntegrationError, type JsonRecord } from '../integration/safety.mts'
import type { BusinessScope, BusinessSession, UploadedAsset } from './business.mts'
import type { RecoveryEnvironment } from './context.mts'
import type { SyntheticClip, SyntheticJpeg } from './media-fixtures.mts'
import type { ProviderCaller } from './provider.mts'

export type TimelineEntry = {
  readonly at: string
  readonly phase: string
  readonly event: string
  readonly detail: JsonRecord
}

export type CheckEntry = {
  readonly at: string
  readonly name: string
  readonly ok: boolean
  readonly detail?: string
}

export type DrillOptions = {
  readonly runId: string
  readonly runtimeRoot: string
  readonly evidenceDir: string
  readonly stage: 'core' | 'full'
  readonly keepWorkdir: boolean
}

export type MediaSet = {
  readonly clipV1: SyntheticClip
  readonly clipV2: SyntheticClip
  readonly clipMissing: SyntheticClip
  readonly outputJpeg: SyntheticJpeg
}

export type UploadedSource = {
  readonly assetId: string
  readonly v1: UploadedAsset
  readonly v2: UploadedAsset
}

export type MappingView = {
  readonly version: string
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameIndex: number
  readonly frameStartPts: number
  readonly frameEndPts: number
}

export type FrameProbe = {
  readonly probe: JsonRecord
  readonly display: JsonRecord
}

export type CreatedJob = {
  readonly jobId: string
  readonly intentKey: string
  readonly job: JsonRecord
}

export type FixtureScope = RecoveryEnvironment['state']['scopes'][number]

export type DrillState = {
  readonly options: DrillOptions
  env: RecoveryEnvironment
  readonly timeline: TimelineEntry[]
  readonly checks: CheckEntry[]
  readonly phases: JsonRecord
  readonly secretList: string[]
  scope: FixtureScope
  caller: ProviderCaller
  session: BusinessSession
  biz: BusinessScope
  media: MediaSet
  source: UploadedSource
  mapping: MappingView
  requestPoint: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  sourceReadinessEnvelope: JsonRecord
  ids: Record<string, string>
  probe: JsonRecord
  display: JsonRecord
  storage: JsonRecord
  failure: JsonRecord | undefined
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

export function futureIso(offsetMs = 900_000): string {
  return new Date(Date.now() + offsetMs).toISOString()
}

export function addTimeline(state: DrillState, phase: string, event: string, detail: JsonRecord = {}): void {
  state.timeline.push({ at: nowIso(), phase, event, detail })
}

export function recordCheck(state: DrillState, name: string, ok: boolean, detail?: string): void {
  state.checks.push({
    at: nowIso(),
    name,
    ok,
    ...(detail === undefined ? {} : { detail }),
  })
}

export function check(state: DrillState, name: string, ok: boolean, detail?: string): void {
  recordCheck(state, name, ok, detail)
  if (!ok) {
    throw new IntegrationError('RECOVERY_CHECK_FAILED', `${name}${detail === undefined ? '' : `：${detail}`}`)
  }
}
