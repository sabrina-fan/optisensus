import type { PlatformContext, ProbeRequestV3, ReadGrantV3 } from './mp-003-contract.ts'
import type { ProbeOutcomeV3 } from './mp-003-client.ts'
import { previewGeometryOf } from './mp-003-preview.ts'
import { validateProbeResultShape } from './mp-003-probe-result.ts'
import { isRecord, nonEmpty } from './mp-003-validation-common.ts'
import {
  issueMediaReadGrant,
  mediaContractFailure,
  validateCallerContextSource,
  validateReadGrantForSource,
} from './media-primitives-grant.ts'
import {
  MEDIA_PRIMITIVE_CONTRACT_VERSION,
  mediaPrimitiveFailure,
  type MediaAuditEvent,
  type MediaAuditSink,
  type MediaGrantPurpose,
  type MediaNormalizedSource,
  type MediaProbeBaseInput,
  type MediaProbeCallOptions,
  type MediaProbeResult,
  type MediaPrimitiveFailure,
  type ProbeMediaSourceInput,
  type ProbeMediaWithGrantInput,
} from './media-primitives-types.ts'

type PrecheckOk = {
  readonly kind: 'ok'
  readonly source: MediaNormalizedSource
}

type ProbePrecheck = PrecheckOk | MediaPrimitiveFailure

type AuditableInput = MediaProbeBaseInput & {
  readonly purpose?: MediaGrantPurpose | null
}

function cancelledFailure(): MediaPrimitiveFailure {
  return mediaPrimitiveFailure('MEDIA_PROBE_CANCELLED', 'probe_cancelled')
}

function timeoutFailure(): MediaPrimitiveFailure {
  return mediaPrimitiveFailure('MEDIA_PROBE_TIMEOUT', 'probe_timeout', { retryable: true })
}

function precheck(input: MediaProbeBaseInput): ProbePrecheck {
  const contractVersion = input.contractVersion ?? MEDIA_PRIMITIVE_CONTRACT_VERSION
  const contractFailure = mediaContractFailure(contractVersion)
  if (contractFailure !== undefined) return contractFailure
  const checked = validateCallerContextSource(input.caller, input.context, input.source)
  if (checked.kind === 'error') return checked
  if (input.signal?.aborted) return cancelledFailure()
  return { kind: 'ok', source: checked.source }
}

function probeRequestOf(
  context: PlatformContext,
  source: MediaNormalizedSource,
  readGrant: ReadGrantV3,
): ProbeRequestV3 {
  return {
    contractVersion: MEDIA_PRIMITIVE_CONTRACT_VERSION,
    context: {
      clientId: context.clientId,
      environment: context.environment,
      tenantId: context.tenantId,
      namespace: context.namespace,
      actorId: context.actorId,
      traceId: context.traceId,
    },
    assetVersionId: source.assetVersionId,
    source: {
      role: 'source',
      url: readGrant.url,
      expiresAt: readGrant.expiresAt,
      sha256: source.sha256,
      byteSize: source.byteSize,
      objectVersion: source.objectVersion,
    },
  }
}

function callOptionsOf(input: MediaProbeBaseInput): MediaProbeCallOptions {
  return {
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
  }
}

function outcomeFailure(outcome: Exclude<ProbeOutcomeV3, { readonly kind: 'found' }>): MediaPrimitiveFailure {
  if (outcome.code === 'CANCELLED') return cancelledFailure()
  if (outcome.code === 'TIMEOUT') return timeoutFailure()
  if (outcome.status !== null && outcome.status >= 200 && outcome.status < 300) {
    return mediaPrimitiveFailure('MEDIA_PROBE_INVALID', 'probe_response_invalid', {
      status: outcome.status,
      platformCode: outcome.code,
    })
  }
  const unavailable = outcome.retryable || outcome.status === null || outcome.status >= 500
  if (unavailable) {
    return mediaPrimitiveFailure('MEDIA_PROBE_UNAVAILABLE', 'probe_unavailable', {
      status: outcome.status,
      platformCode: outcome.code,
      retryable: true,
    })
  }
  return mediaPrimitiveFailure('MEDIA_PROBE_REJECTED', 'probe_rejected', {
    status: outcome.status,
    platformCode: outcome.code,
    retryable: outcome.retryable,
  })
}

function abortOrTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'TimeoutError' || error.name === 'AbortError'
}

function errorField(error: unknown, key: string): unknown {
  return isRecord(error) ? error[key] : undefined
}

function errorStatus(error: unknown): number | null {
  const status = errorField(error, 'status')
  return typeof status === 'number' ? status : null
}

function errorPlatformCode(error: unknown): string | null {
  const code = errorField(error, 'code')
  return typeof code === 'string' ? code : null
}

function thrownFailure(error: unknown, signal: AbortSignal | undefined): MediaPrimitiveFailure {
  if (signal?.aborted) return cancelledFailure()
  if (abortOrTimeout(error)) return timeoutFailure()
  return mediaPrimitiveFailure('MEDIA_PROBE_UNAVAILABLE', 'probe_unavailable', {
    status: errorStatus(error),
    platformCode: errorPlatformCode(error),
    retryable: true,
  })
}

function resultFailureOf(
  value: unknown,
  source: MediaNormalizedSource,
  requireEndConfirmed: boolean,
  requireDisplayGeometryMatch: boolean,
): MediaPrimitiveFailure | undefined {
  const shape = validateProbeResultShape(value, {
    requireEndConfirmed,
    requireDisplayGeometryMatch,
  })
  if (!shape.ok) {
    if (shape.reason === 'source_end_not_confirmed') {
      return mediaPrimitiveFailure('MEDIA_PROBE_INDETERMINATE', shape.reason)
    }
    return mediaPrimitiveFailure('MEDIA_PROBE_INVALID', shape.reason)
  }
  if (shape.probe.assetVersionId !== source.assetVersionId) {
    return mediaPrimitiveFailure('MEDIA_PROBE_MISMATCH', 'probe_version_mismatch')
  }
  if (shape.probe.sourceObjectVersion !== source.objectVersion) {
    return mediaPrimitiveFailure('MEDIA_PROBE_MISMATCH', 'probe_object_version_mismatch')
  }
  return undefined
}

async function executeProbe(
  input: MediaProbeBaseInput,
  precheckResult: PrecheckOk,
  readGrant: ReadGrantV3,
): Promise<MediaProbeResult> {
  if (input.signal?.aborted) return cancelledFailure()
  const request = probeRequestOf(input.context, precheckResult.source, readGrant)
  let outcome: ProbeOutcomeV3
  try {
    outcome = await input.media.probeMediaV3(request, callOptionsOf(input))
  } catch (error) {
    return thrownFailure(error, input.signal)
  }
  if (outcome.kind !== 'found') return outcomeFailure(outcome)
  const requireDisplayGeometryMatch = input.requireDisplayGeometryMatch ?? true
  const failure = resultFailureOf(
    outcome.value,
    precheckResult.source,
    input.requireEndConfirmed ?? true,
    requireDisplayGeometryMatch,
  )
  if (failure !== undefined) return failure
  const geometry = previewGeometryOf(outcome.value, { requireDisplayGeometryMatch })
  if (!geometry.ok) return mediaPrimitiveFailure('MEDIA_PROBE_INVALID', geometry.reason)
  return { kind: 'found', probe: outcome.value, geometry, readGrant: request.source }
}

function textOrNull(value: unknown): string | null {
  return nonEmpty(value) ? value : null
}

function auditEventOf(
  input: AuditableInput,
  result: MediaProbeResult,
  started: number,
  now: () => number,
): MediaAuditEvent {
  const found = result.kind === 'found'
  return {
    operation: 'media.probe',
    contractVersion: input.contractVersion ?? MEDIA_PRIMITIVE_CONTRACT_VERSION,
    assetVersionId: textOrNull(input.source.assetVersionId),
    objectVersion: textOrNull(input.source.objectVersion ?? input.source.assetVersionId),
    namespace: textOrNull(input.context.namespace),
    actorId: textOrNull(input.context.actorId),
    traceId: textOrNull(input.context.traceId),
    purpose: input.purpose ?? null,
    outcome: found ? 'found' : 'error',
    code: found ? null : result.code,
    reason: found ? null : result.reason,
    status: found ? null : result.status,
    platformCode: found ? null : result.platformCode,
    retryable: found ? false : result.retryable,
    durationMs: Math.max(0, now() - started),
  }
}

function emitAudit(sink: MediaAuditSink | undefined, event: MediaAuditEvent): void {
  if (sink === undefined) return
  try {
    sink(event)
  } catch {
    // 审计失败不得改变探针结果
  }
}

async function probeSourceInner(input: ProbeMediaSourceInput, now: () => number): Promise<MediaProbeResult> {
  const pre = precheck(input)
  if (pre.kind === 'error') return pre
  const grant = await issueMediaReadGrant({
    platform: input.platform,
    caller: input.caller,
    source: input.source,
    purpose: input.purpose,
    requireHttpsGrant: input.requireHttpsGrant === true,
    now,
  })
  if (grant.kind === 'error') return grant
  return executeProbe(input, pre, grant.readGrant)
}

export async function probeMediaSource(input: ProbeMediaSourceInput): Promise<MediaProbeResult> {
  const now = input.now ?? Date.now
  const started = now()
  const outcome = await probeSourceInner(input, now)
  emitAudit(input.onAudit, auditEventOf(input, outcome, started, now))
  return outcome
}

async function probeWithGrantInner(
  input: ProbeMediaWithGrantInput,
  now: () => number,
): Promise<MediaProbeResult> {
  const pre = precheck(input)
  if (pre.kind === 'error') return pre
  const grantFailure = validateReadGrantForSource(input.readGrant, pre.source, {
    requireHttpsGrant: input.requireHttpsGrant === true,
    now,
  })
  if (grantFailure !== undefined) return grantFailure
  return executeProbe(input, pre, input.readGrant)
}

export async function probeMediaWithGrant(input: ProbeMediaWithGrantInput): Promise<MediaProbeResult> {
  const now = input.now ?? Date.now
  const started = now()
  const outcome = await probeWithGrantInner(input, now)
  emitAudit(input.onAudit, auditEventOf(input, outcome, started, now))
  return outcome
}
