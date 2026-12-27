import type {
  FrameRequestV2,
  JobRequestV3,
  TrimJobRequestV32,
  MediaTime,
  ProbeResultV3,
} from '../../src/mp-003-contract.ts'

export type SimulatedRequest = FrameRequestV2 | JobRequestV3 | TrimJobRequestV32

export type Row = Record<string, unknown>

export type SimulatorClaims = {
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  actorId?: string
  scope: string
}

export type SimulatorRequestLog = {
  method: string
  path: string
  status: number | 'dropped'
  body: unknown
  traceId: string | undefined
}

type SimulatorUsageTotal = {
  unit: string
  measured: number | null
  estimated: number | null
  unknownCount: number
}

export type SimulatedExecution = {
  executionId: string
  usageId: string
  assetVersionId: string
  idempotencyKey: string
  requestDigest: string
  request: SimulatedRequest
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  progress: number
  output?: Row
  preparedOutput?: Row
  error?: { code: string; traceId: string; retryable: boolean }
  cancelRequested: boolean
  authorizationExpiresAt: string
  usageState: 'reserved' | 'settled' | 'released'
  usageTotals: SimulatorUsageTotal[]
  events: { seq: number; type: string; attemptId: string | null; payload: Row; createdAt: string }[]
  createdAt: string
}

export type ProbeFixture = Partial<ProbeResultV3>

export type DeriveFixture = {
  output: { format: 'wav' } | TrimJobRequestV32['output']
  bytes: Buffer
  hold?: boolean
}

export type FrameFixture = {
  bytes?: Buffer
  sha256?: string
  byteSize?: number
  contentType?: string
  width?: number
  height?: number
  actual?: MediaTime
  frameInterval?: { index: number; firstPts: number; endPts: number }
  onHeld?: (execution: SimulatedExecution) => void
  hold?: boolean
  fail?: { code: string; retryable?: boolean }
}

export type TranscodeFixture = {
  bytes?: Buffer
  sha256?: string
  byteSize?: number
  contentType?: string
  durationPts?: number
  timeBaseNumerator?: number
  timeBaseDenominator?: number
  width?: number
  height?: number
  fileName?: string
  hold?: boolean
  fail?: { code: string; retryable?: boolean }
}

export type Mp003SimulatorOptions = {
  allowLoopbackHttpGrants?: boolean
  frameOutputMode?: 'synthetic' | 'write-grant'
}

export type SimulatorProbeOverride = Row | ((base: Row, request: Row) => Row)

export type SimulatorFaults = {
  submitDrop: ('after-persist' | 'before-persist' | 'timeout-before-persist')[]
  cancelAlways?: 403 | 503 | 'malformed'
  cancelDelays: number[]
  submitDelays: number[]
  holdNextSubmitBeforePersist?: () => Promise<void>
  holdNextRenewReceipt?: (send: () => void) => void
  submitStatuses: { status: number; code: string; retryable: boolean }[]
  probeStatuses: { status: number; code: string; retryable: boolean }[]
  rateLimitRemaining: number
  lookupFaults: ('404' | '503' | 'timeout')[]
  lookupAlways?: '404' | '503' | 'timeout'
  getFaults: ('404' | '503' | 'timeout')[]
  getAlways?: '404' | '503' | 'timeout'
}

export type Mp003Simulator = {
  readonly url: string
  readonly version: string
  readonly requests: SimulatorRequestLog[]
  readonly executions: Map<string, SimulatedExecution>
  readonly faults: SimulatorFaults
  lookupByKey(
    claims: Pick<SimulatorClaims, 'clientId' | 'environment' | 'tenantId' | 'ownerNamespace'>,
    idempotencyKey: string,
    operation?: string,
  ): SimulatedExecution | undefined
  executionOf(executionId: string): SimulatedExecution | undefined
  submissionsFor(idempotencyKey: string): SimulatorRequestLog[]
  dropNextReceiptAfterPersist(): void
  dropNextBeforePersist(): void
  delayNextCancel(milliseconds: number): void
  delayNextSubmit(milliseconds: number): void
  holdNextSubmitBeforePersist(hold: () => Promise<void>): void
  loseGrants(executionId?: string): void
  rateLimitNextSubmits(count: number): void
  failNextLookup(kind: '404' | '503' | 'timeout'): void
  failAllLookups(kind: '404' | '503' | 'timeout' | undefined): void
  failNextGet(kind: '404' | '503' | 'timeout'): void
  failAllGets(kind: '404' | '503' | 'timeout' | undefined): void
  failNextSubmit(status: number, code: string, retryable?: boolean): void
  failNextProbe(status: number, code: string, retryable?: boolean): void
  setProbeOverride(override?: SimulatorProbeOverride): void
  progress(executionId: string, value: number): void
  appendRawEvent(executionId: string, type: string, payload: Row): void
  setProbe(assetVersionId: string, fixture: ProbeFixture): void
  setDeriveFixture(assetVersionId: string, fixture: DeriveFixture): void
  setTranscodeFixture(assetVersionId: string, fixture: TranscodeFixture): void
  clearTranscodeFixture(assetVersionId: string): void
  setFrameFixture(assetVersionId: string, fixture: FrameFixture): void
  clearFrameFixture(assetVersionId: string): void
  complete(executionId: string, output?: Row): Row
  completeUploaded(executionId: string): Promise<Row>
  fail(executionId: string, code: string, retryable?: boolean): void
  cancel(executionId: string): void
  setUsageTotals(executionId: string, totals: readonly SimulatorUsageTotal[]): void
  setUsageDetailDelay(milliseconds: number): void
  setReverseEvents(reverse: boolean): void
  resetRequests(): void
  close(): Promise<void>
}
