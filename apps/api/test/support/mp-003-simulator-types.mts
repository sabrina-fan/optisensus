import type { FrameRequestV2, JobRequestV3 } from '../../src/mp-003-contract.ts'

export type SimulatedRequest = FrameRequestV2 | JobRequestV3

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

export type SimulatorUsageTotal = {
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
  error?: { code: string; traceId: string; retryable: boolean }
  cancelRequested: boolean
  authorizationExpiresAt: string
  usageState: 'reserved' | 'settled' | 'released'
  usageTotals: SimulatorUsageTotal[]
  events: { seq: number; type: string; attemptId: string | null; payload: Row; createdAt: string }[]
  createdAt: string
}

export type SimulatorFaults = {
  submitDrop: ('after-persist' | 'before-persist')[]
  submitStatuses: { status: number; code: string; retryable: boolean }[]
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
  rateLimitNextSubmits(count: number): void
  failNextLookup(kind: '404' | '503' | 'timeout'): void
  failAllLookups(kind: '404' | '503' | 'timeout' | undefined): void
  failNextGet(kind: '404' | '503' | 'timeout'): void
  failAllGets(kind: '404' | '503' | 'timeout' | undefined): void
  failNextSubmit(status: number, code: string, retryable?: boolean): void
  progress(executionId: string, value: number): void
  appendRawEvent(executionId: string, type: string, payload: Row): void
  complete(executionId: string, output?: Row): Row
  fail(executionId: string, code: string, retryable?: boolean): void
  cancel(executionId: string): void
  setUsageTotals(executionId: string, totals: readonly SimulatorUsageTotal[]): void
  setReverseEvents(reverse: boolean): void
  resetRequests(): void
  close(): Promise<void>
}
