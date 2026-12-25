import type { JsonRecord } from '../integration/safety.mts'
import type { RecoveryEnvironment } from './context.mts'
import {
  claimExecution,
  executionComplete,
  executionEvents,
  executionGet,
  executionLookup,
  executionProgress,
  executionUsageReceipt,
  reapExecutions,
  type ExecutionAttempt,
  type PlatformResponse,
} from './platform.mts'
import { platformBaseUrlOf, providerToken, type KeyChoice, type ProviderCaller } from './provider-auth.mts'

export type ProviderAttemptResult = {
  readonly status: number
  readonly attempt?: ExecutionAttempt
  readonly response: PlatformResponse
}

export async function providerClaim(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly executionId: string
  readonly leaseOwner: string
  readonly leaseTtlMs?: number
  readonly key?: KeyChoice
}): Promise<ProviderAttemptResult> {
  return claimExecution({
    baseUrl: platformBaseUrlOf(input.env),
    token: providerToken(input.env, input.caller, input.key === undefined ? {} : { key: input.key }),
    executionId: input.executionId,
    leaseOwner: input.leaseOwner,
    ...(input.leaseTtlMs === undefined ? {} : { leaseTtlMs: input.leaseTtlMs }),
  })
}

export async function providerProgress(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly executionId: string
  readonly attempt: ExecutionAttempt
  readonly progress: number
  readonly key?: KeyChoice
}): Promise<PlatformResponse> {
  return executionProgress({
    baseUrl: platformBaseUrlOf(input.env),
    token: providerToken(input.env, input.caller, input.key === undefined ? {} : { key: input.key }),
    executionId: input.executionId,
    attemptId: input.attempt.attemptId,
    fencingToken: input.attempt.fencingToken,
    progress: input.progress,
  })
}

export async function providerUsageReceipt(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly executionId: string
  readonly attempt: ExecutionAttempt
  readonly meters?: readonly {
    readonly unit: string
    readonly source: 'measured'
    readonly quantity: number
  }[]
  readonly key?: KeyChoice
  readonly sequence?: number
}): Promise<PlatformResponse> {
  const meters = input.meters ?? [
    { unit: 'provider_fee_micros', source: 'measured', quantity: 360 },
    { unit: 'compute_ms', source: 'measured', quantity: 1200 },
  ]
  const suffix = `a${String(input.attempt.attemptNumber)}`
  return executionUsageReceipt({
    baseUrl: platformBaseUrlOf(input.env),
    token: providerToken(input.env, input.caller, input.key === undefined ? {} : { key: input.key }),
    executionId: input.executionId,
    attemptId: input.attempt.attemptId,
    providerRequestId: `synthetic-provider-${input.executionId.slice(-8)}-${suffix}`,
    receiptKey: `qa-rec-receipt-${input.executionId.slice(-8)}-${suffix}`,
    meters,
  })
}

export async function providerComplete(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly executionId: string
  readonly attempt: ExecutionAttempt
  readonly output: JsonRecord
  readonly key?: KeyChoice
}): Promise<PlatformResponse> {
  return executionComplete({
    baseUrl: platformBaseUrlOf(input.env),
    token: providerToken(input.env, input.caller, input.key === undefined ? {} : { key: input.key }),
    executionId: input.executionId,
    attemptId: input.attempt.attemptId,
    fencingToken: input.attempt.fencingToken,
    output: input.output,
  })
}

export async function providerEvents(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly executionId: string
}): Promise<readonly JsonRecord[]> {
  const result = await executionEvents({
    baseUrl: platformBaseUrlOf(input.env),
    token: providerToken(input.env, input.caller),
    executionId: input.executionId,
  })
  return result.events
}

export async function providerGetExecution(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly executionId: string
  readonly traceId: string
}): Promise<PlatformResponse> {
  return executionGet({
    baseUrl: platformBaseUrlOf(input.env),
    token: providerToken(input.env, input.caller),
    executionId: input.executionId,
    tenantId: input.env.manifest.identity.tenantId,
    caller: { ownerNamespace: input.caller.ownerNamespace, actorId: input.caller.actorId },
    traceId: input.traceId,
  })
}

function lookupBody(
  input: {
    readonly env: RecoveryEnvironment
    readonly caller: ProviderCaller
    readonly version: 'v1' | 'v2' | 'v3'
    readonly idempotencyKey: string
    readonly traceId: string
  },
  context: JsonRecord,
): JsonRecord {
  if (input.version === 'v1') {
    return { contractVersion: '0.1.0', context, idempotencyKey: input.idempotencyKey }
  }
  if (input.version === 'v2') {
    return {
      contractVersion: '0.2.0',
      context,
      operation: 'media.frame',
      idempotencyKey: input.idempotencyKey,
    }
  }
  return {
    contractVersion: '0.3.0',
    context,
    operation: 'media.frame',
    idempotencyKey: input.idempotencyKey,
  }
}

export async function providerLookup(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly version: 'v1' | 'v2' | 'v3'
  readonly idempotencyKey: string
  readonly traceId: string
}): Promise<PlatformResponse> {
  const token = providerToken(input.env, input.caller)
  const context = {
    clientId: input.env.manifest.identity.primary.clientId,
    environment: input.env.manifest.identity.environment,
    tenantId: input.env.manifest.identity.tenantId,
    namespace: input.caller.ownerNamespace,
    actorId: input.caller.actorId,
    traceId: input.traceId,
  }
  const body = lookupBody(input, context)
  return executionLookup(platformBaseUrlOf(input.env), token, input.version, body)
}

export async function providerReap(input: {
  readonly env: RecoveryEnvironment
  readonly caller: ProviderCaller
  readonly key?: KeyChoice
}): Promise<{ status: number; reaped: readonly JsonRecord[]; response: PlatformResponse }> {
  return reapExecutions(
    platformBaseUrlOf(input.env),
    providerToken(input.env, input.caller, input.key === undefined ? {} : { key: input.key }),
  )
}
