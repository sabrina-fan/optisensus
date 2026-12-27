import type { KeyObject } from 'node:crypto'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'

export type OutputMutation =
  | 'none'
  | 'wrong_frame'
  | 'wrong_source'
  | 'unproven_actual'
  | 'wrong_sha'
  | 'wrong_size'
  | 'wrong_dims'
  | 'undecodable'
  | 'oversize'
  | 'missing_output'
  | 'format_invalid'

export type ExecutionFault = {
  readonly code: string
  readonly retryable?: boolean
  readonly delayMs?: number
}

type ProbeMutation = Partial<{
  width: number
  height: number
  codedWidth: number
  codedHeight: number
  rotation: 0 | 90 | 180 | 270
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameRateNumerator: number
  frameRateDenominator: number
  endConfirmed: boolean
  videoCodec: string
  sourceObjectVersion: string
  assetVersionId: string
}>

export type PlatformConfig = {
  keyId: string
  issuer: string
  audience: string
  clientId: string
  environment: string
  tenantId: string
  ownerNamespace: string
  scope: string
  publicKey: KeyObject
}

export type Claims = {
  iss: string
  aud: string
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  actorId?: string
  scope: string
  iat: number
  exp: number
  jti?: string
}

export type MediaContext = {
  clientId?: unknown
  environment?: unknown
  tenantId?: unknown
  namespace?: unknown
  actorId?: unknown
  traceId?: unknown
}

export type FrameRequest = {
  contractVersion: string
  operation: string
  context: MediaContext
  idempotencyKey: string
  assetVersionId: string
  transfer: {
    readGrants: {
      role: string
      url: string
      expiresAt: string
      sha256: string
      byteSize: number
      objectVersion: string
    }[]
    writeGrant: { url: string; expiresAt: string; maxBytes: number; contentType: string }
  }
  selection: {
    strategy: string
    point?: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  }
  output: {
    format: string
    sizing: { mode: string; maxLongEdge?: number; maxWidth?: number; maxHeight?: number }
    quality?: number
  }
}

type SimEvent = {
  seq: number
  type: string
  attemptId: string | null
  payload: Record<string, unknown>
  createdAt: string
}

type UsageTotal = {
  unit: string
  measured: number | null
  estimated: number | null
  unknownCount: number
}

export type ExecutionRecord = {
  executionId: string
  usageId: string
  assetVersionId: string
  idempotencyKey: string
  requestDigest: string
  request: FrameRequest
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  progress: number
  cancelRequested: boolean
  usageState: 'reserved' | 'settled' | 'released'
  usageTotals: UsageTotal[]
  output?: Record<string, unknown>
  error?: { code: string; retryable: boolean; traceId: string }
  events: SimEvent[]
  createdAt: string
}

type RegisteredSource = { readonly path: string }

export type FrameStudioPlatform = {
  readonly url: string
  readonly assetsUrl: string
  readonly assets: AssetsPlatformStub
  readonly executions: Map<string, ExecutionRecord>
  readonly uploads: { executionId: string; versionId: string }[]
  registerSource(versionId: string, path: string): void
  clearSource(versionId: string): void
  setProbeMutation(value: ProbeMutation | undefined): void
  setProbeDelay(ms: number): void
  setOutputMutation(value: OutputMutation): void
  setOutputViaWriteGrant(value: boolean): void
  queueExecutionFault(fault: ExecutionFault): void
  setExecutionDelay(ms: number): void
  holdExecution(intentKey: string): () => void
  setCancelHold(value: boolean): void
  dropNextSubmit(): void
  holdNextSubmit(hold: () => Promise<void>, disconnect?: boolean): void
  readonly submittedKeys: readonly string[]
  readonly lookupKeys: readonly string[]
  finishCancellation(executionId: string): boolean
  appendEvent(executionId: string, type: string, payload: Record<string, unknown>): void
  completeWithOutput(executionId: string, output: Record<string, unknown> | undefined): void
  failExecution(executionId: string, code: string, retryable?: boolean): void
  close(): Promise<void>
}

export type UploadSourceInfo = {
  readonly versionId: string
  readonly fileName: string
  readonly sha256: string
  readonly contentType: string
  readonly byteSize: number
}

export type PlatformState = {
  readonly config: PlatformConfig
  readonly assetsUrl: string
  readonly assets: AssetsPlatformStub
  readonly sources: Map<string, RegisteredSource>
  readonly executions: Map<string, ExecutionRecord>
  readonly byKey: Map<string, string>
  readonly uploads: { executionId: string; versionId: string }[]
  probeMutation: ProbeMutation | undefined
  probeDelayMs: number
  resolveUploadSource: ((info: UploadSourceInfo) => string | undefined) | undefined
  outputMutation: OutputMutation
  outputViaWriteGrant: boolean
  executionFaults: ExecutionFault[]
  executionDelayMs: number
  readonly executionGates: Map<string, Promise<void>>
  cancelHold: boolean
  submitDrops: ('before-persist' | 'after-persist' | { hold: () => Promise<void>; disconnect: boolean })[]
  submittedKeys: string[]
  lookupKeys: string[]
  eventSeq: number
  workerKey: KeyObject
}
