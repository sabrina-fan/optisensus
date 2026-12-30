import type { KeyObject } from 'node:crypto'
import type { SimAnalysisScenario, SimSpeechScenario, SimSpeechState } from './mp-006-simulator-types.mts'

export const SIM005_VERSION = '0.8.0'

type SimCny = { readonly currency: 'CNY'; readonly amount: string }
export type SimModelCost = {
  readonly profileKey: string
  readonly priceVersion: string
  readonly priceSource?: 'unknown'
  readonly estimatedCny: SimCny | null
  readonly calculatedCny: SimCny | null
  readonly chargedCny: SimCny | null
}

export type SimulatorOptions = {
  readonly modelCost?: SimModelCost
  readonly clientId: string
  readonly tenantId: string
  readonly environment: string
  readonly keyId: string
  readonly issuer: string
  readonly audience: string
  readonly publicKey: KeyObject
  readonly baseScope: string
  readonly adminClientId?: string
  readonly adminKeyId?: string
  readonly adminPublicKey?: KeyObject
  readonly catalogClientId?: string
}

export type SimRequestClaims = {
  readonly clientId: string
  readonly environment: string
  readonly tenantId: string
  readonly ownerNamespace: string
  readonly actorId: string
  readonly scope: string
  readonly catalogClientId?: string
}

export type SimRequestRecord = {
  readonly method: string
  readonly path: string
  readonly search: string
  readonly traceHeader: string | undefined
  readonly headers: Readonly<Record<string, string | undefined>>
  claims?: SimRequestClaims
  body?: unknown
}

export type SimParameterField = {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum'
  required?: boolean
  default?: unknown
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  enum?: string[]
}

type SimRateLimit = { maxRequests: number; windowMs: number }

export type SimUsageShape = 'full' | 'tokens-only' | 'text-detail'

export type SimGenerationKind = 'image' | 'video' | 'workflow'
export type SimGenerationRole =
  | 'reference'
  | 'first_frame'
  | 'last_frame'
  | 'video_reference'
  | 'audio_reference'
  | 'mask'

export type SimGenerationConfig = {
  kinds: SimGenerationKind[]
  aspectRatios: string[]
  resolutions: string[]
  maxCount: number
  referenceRoles: SimGenerationRole[]
  maxReferences: number
  workflows: { key: string; versions: string[] }[]
}

export type SimProfileConfig = {
  chatModes?: Record<string, unknown>
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string[]
  parameters: Record<string, SimParameterField>
  rateLimit: SimRateLimit | null
  providerOptions: Record<string, unknown>
  generation?: SimGenerationConfig
  usageShape?: SimUsageShape
}

export type SimProfileInput = {
  purpose: string
  profileKey: string
  displayName?: string
  modelId: string
  provider?: string
  credentialAlias?: string
  capabilities?: string[]
  parameters?: Record<string, SimParameterField>
  rateLimit?: SimRateLimit | null
  providerOptions?: Record<string, unknown>
  generation?: SimGenerationConfig
  usageShape?: SimUsageShape
  published?: boolean
}

export type SimProfileChange = {
  displayName?: string
  modelId?: string
  provider?: string
  credentialAlias?: string
  capabilities?: string[]
  parameters?: Record<string, SimParameterField>
  rateLimit?: SimRateLimit | null
  providerOptions?: Record<string, unknown>
  generation?: SimGenerationConfig
}

export type SimVersion = {
  version: number
  action: 'publish' | 'rollback'
  sourceVersion: number | null
  purpose: string
  displayName: string
  config: SimProfileConfig
  changeSummary: string | null
  actorId: string
  createdAt: string
}

export type SimProfile = {
  profileKey: string
  purpose: string
  displayName: string
  draft: SimProfileConfig
  enabled: boolean
  authorizationState: 'active' | 'revoked'
  authorizationExpiresAt: string | null
  publishedVersion: number | null
  versions: SimVersion[]
  rateCount: number
  draftUpdatedBy: string
  draftUpdatedAt: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type SimCredential = {
  alias: string
  provider: string
  mode: 'mock' | 'encrypted'
  secret: string
  status: 'active' | 'revoked'
  keyId: string | null
  fingerprint: string
  createdBy: string
  updatedBy: string
  createdAt: string
  updatedAt: string
}

type SimInvocationStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'unknown'
  | 'interrupted'

type SimStreamState = { complete: boolean; chunkCount: number }

export type SimUsage = {
  textDetails?: Record<string, string | number>
  inputTokens: number
  outputTokens: number
  totalTokens: number
  providerFeeMicros?: number
  providerFeeCny?: { currency: 'CNY'; amount: string }
}

export type SimModeStatus = 'succeeded' | 'failed' | 'interrupted'

export type SimModeOutcome = {
  readonly status: SimModeStatus
  readonly output: unknown
  readonly error: { readonly code: string; readonly retryable: boolean } | null
  readonly usage: SimUsage | null
  readonly stream: { readonly complete: boolean; readonly chunkCount: number } | null
}

type SimInvocationError = { code: string; retryable: boolean }

export type SimInvocationInput = Readonly<
  Pick<SimInvocation, 'purpose' | 'profileKey' | 'idempotencyKey' | 'parameters'>
> & {
  readonly expectedPriceVersion?: string
  readonly expectedModel?: { readonly modelId: string; readonly configVersion: number }
  readonly input: Record<string, unknown>
}

export type SimInvocation = {
  readonly cost?: SimModelCost
  id: string
  usageId: string
  ownerNamespace: string
  actorId: string
  traceId: string
  idempotencyKey: string
  requestDigest: string
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  credentialAlias: string
  parameters: Record<string, unknown>
  inputDigest: string
  depth?: unknown
  generation?: unknown
  providerRequestId: string | null
  status: SimInvocationStatus
  cancelRequested: boolean
  output: unknown
  error: SimInvocationError | null
  usage: SimUsage | null
  stream: SimStreamState | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
  async: boolean
}

export type SimOperation = {
  kind: 'submit' | 'lookup' | 'cancel'
  invocationId: string
  modelId: string
  configVersion: number
  credentialAlias: string
  providerRequestId: string | null
  outcome: string
}

export type SimUsageOverride = {
  readonly usageId?: string
  readonly state?: 'reserved' | 'settled' | 'released' | 'unknown'
  readonly feeUnknown?: boolean
  readonly quantity?: number
  readonly executionId?: string | null
  readonly assetVersionId?: string | null
}

type SimFailure = { status: number; code: string }
type SimOverride = { status: number; body: unknown }

export class SimHttpError extends Error {
  override readonly name = 'SimHttpError'
  readonly status: number
  readonly code: string
  readonly retryable: boolean

  constructor(status: number, code: string, retryable = false) {
    super(code)
    this.status = status
    this.code = code
    this.retryable = retryable
  }
}

export type SimulatorState = {
  readonly prices: Map<string, SimModelCost>
  readonly options: SimulatorOptions
  readonly speech: SimSpeechState
  readonly requests: SimRequestRecord[]
  readonly operations: SimOperation[]
  readonly profiles: Map<string, Map<string, SimProfile>>
  readonly credentials: Map<string, Map<string, SimCredential>>
  readonly invocations: Map<string, SimInvocation>
  readonly idempotency: Map<string, SimInvocation>
  readonly failures: SimFailure[]
  readonly submitFailures: SimFailure[]
  readonly lookupFailures: SimFailure[]
  readonly speechFailures: SimFailure[]
  readonly usageOverrides: Map<string, SimUsageOverride>
  readonly usageDetailFailures: SimFailure[]
  heldModelDetail?: { ownerNamespace: string; usageId?: string }
  nextUsageOverride: SimUsageOverride | undefined
  readonly holds: Map<string, { versionId: string; holderId: string; ownerNamespace: string }>
  override: SimOverride | undefined
  capabilityExtra: Record<string, unknown> | undefined
  adminExtra: SimAdminExtra | undefined
  dropResponseAfterCommit: boolean
  dropSpeechResponseAfterCommit: boolean
  omitNextSubmitUsageId: boolean
  sequence: number
}

type SimAdminExtra = {
  profile?: Record<string, unknown>
  draft?: Record<string, unknown>
  credential?: Record<string, unknown>
}

export type SimulatorControls = {
  readonly url: string
  readonly requests: SimRequestRecord[]
  readonly operations: SimOperation[]
  seedProfile(ownerNamespace: string, input: SimProfileInput): SimProfile
  publish(ownerNamespace: string, profileKey: string, change: SimProfileChange): number
  rollback(ownerNamespace: string, profileKey: string, targetVersion: number): number
  setModelCost(cost: SimModelCost): void
  setProfileEnabled(ownerNamespace: string, profileKey: string, enabled: boolean): void
  setAuthorization(
    ownerNamespace: string,
    profileKey: string,
    state: 'active' | 'revoked',
    expiresAt: string | null,
  ): void
  setCredentialStatus(ownerNamespace: string, alias: string, status: 'active' | 'revoked'): void
  seedCredential(
    ownerNamespace: string,
    input: {
      alias: string
      provider?: string
      mode?: 'mock' | 'encrypted'
      secret?: string
    },
  ): SimCredential
  failNext(status: number, code: string): void
  failNextSubmit(status: number, code: string): void
  failNextLookup(status: number, code: string): void
  failNextSpeech(status: number, code: string): void
  setNextUsageOverride(value: SimUsageOverride | undefined): void
  setUsageOverride(usageId: string, value: SimUsageOverride | undefined): void
  failNextUsageDetail(status: number, code: string): void
  holdNextModelDetail(ownerNamespace: string): { readonly usageId?: string; release(): void }
  overrideNext(status: number, body: unknown): void
  setCapabilityExtra(value: Record<string, unknown> | undefined): void
  setAdminExtra(value: SimAdminExtra | undefined): void
  setSpeechExtra(value: Record<string, unknown> | undefined): void
  setSpeechScenario(value: SimSpeechScenario | undefined): void
  setAnalysisOutcome(value: 'speech' | 'review' | undefined): void
  setAnalysisDelayMs(value: number): void
  setSynthesisAudio(value: Record<string, unknown> | undefined): void
  setAnalysisScenario(value: SimAnalysisScenario | undefined): void
  loseNextResponseAfterCommit(): void
  loseNextSpeechResponseAfterCommit(): void
  omitNextInvocationUsageId(): void
  invocation(ownerNamespace: string, invocationId: string): SimInvocation | undefined
  close(): Promise<void>
}
