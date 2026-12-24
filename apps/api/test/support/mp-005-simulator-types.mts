import type { KeyObject } from 'node:crypto'
import type { SimSpeechState } from './mp-006-simulator-types.mts'

export const SIM005_VERSION = '0.1.0'

export type SimulatorOptions = {
  readonly clientId: string
  readonly tenantId: string
  readonly environment: string
  readonly keyId: string
  readonly issuer: string
  readonly audience: string
  readonly publicKey: KeyObject
  readonly baseScope: string
}

export type SimRequestClaims = {
  readonly clientId: string
  readonly environment: string
  readonly tenantId: string
  readonly ownerNamespace: string
  readonly actorId: string
  readonly scope: string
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

export type SimRateLimit = { maxRequests: number; windowMs: number }

export type SimProfileConfig = {
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string[]
  parameters: Record<string, SimParameterField>
  rateLimit: SimRateLimit | null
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
}

export type SimVersion = { version: number; config: SimProfileConfig }

export type SimProfile = {
  profileKey: string
  purpose: string
  displayName: string
  enabled: boolean
  authorizationState: 'active' | 'revoked'
  authorizationExpiresAt: string | null
  publishedVersion: number | null
  versions: SimVersion[]
  rateCount: number
}

export type SimCredential = {
  alias: string
  provider: string
  mode: 'mock' | 'encrypted'
  secret: string
  status: 'active' | 'revoked'
}

export type SimInvocationStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'unknown'

export type SimUsage = {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  providerFeeMicros: number
}

export type SimInvocationError = { code: string; retryable: boolean }

export type SimInvocation = {
  id: string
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
  providerRequestId: string | null
  status: SimInvocationStatus
  cancelRequested: boolean
  output: unknown
  error: SimInvocationError | null
  usage: SimUsage | null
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

export type SimFailure = { status: number; code: string }
export type SimOverride = { status: number; body: unknown }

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
  readonly options: SimulatorOptions
  readonly speech: SimSpeechState
  readonly requests: SimRequestRecord[]
  readonly operations: SimOperation[]
  readonly profiles: Map<string, Map<string, SimProfile>>
  readonly credentials: Map<string, Map<string, SimCredential>>
  readonly invocations: Map<string, SimInvocation>
  readonly idempotency: Map<string, SimInvocation>
  readonly failures: SimFailure[]
  override: SimOverride | undefined
  capabilityExtra: Record<string, unknown> | undefined
  sequence: number
}

export type SimulatorControls = {
  readonly url: string
  readonly requests: SimRequestRecord[]
  readonly operations: SimOperation[]
  seedProfile(ownerNamespace: string, input: SimProfileInput): SimProfile
  publish(ownerNamespace: string, profileKey: string, change: SimProfileChange): number
  rollback(ownerNamespace: string, profileKey: string, targetVersion: number): number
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
  overrideNext(status: number, body: unknown): void
  setCapabilityExtra(value: Record<string, unknown> | undefined): void
  setSpeechExtra(value: Record<string, unknown> | undefined): void
  invocation(ownerNamespace: string, invocationId: string): SimInvocation | undefined
  close(): Promise<void>
}
