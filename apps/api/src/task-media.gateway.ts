import { IdentityConfigError } from './identity-config.js'
import type { IdentityService } from './identity.service.js'
import {
  MP003_CONTRACT,
  type FrameRequestV2,
  type LookupOutcome,
  type LookupRequestV2,
  type PlatformContext,
  type ProbeRequestV3,
  type ReadGrantV3,
} from './mp-003-contract.js'
import {
  type CancelOutcome,
  type EventsOutcome,
  type GetOutcome,
  type RenewOutcome,
  type SubmitOutcome,
  type UsageOutcome,
  type ProbeOutcomeV3,
  type MediaCaller,
} from './mp-003-client-support.js'
import { PlatformMediaClient } from './mp-003-client.js'
import type { ObservabilityRecorder } from './observability-recorder.js'
import { resolveApiConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'
import { taskRequestOf, type TaskRequest } from './task-policy.js'
import type { TaskRecord } from './task-records.js'

const GRANT_HOST = 'https://media-grants.optisensus.invalid'

type Observation = {
  readonly outcome: 'ok' | 'error'
  readonly errorCode?: string
  readonly resultSummary?: Record<string, unknown>
}

function errorCodeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_.-]{1,80}$/u.test(code) ? code : 'CLIENT_ERROR'
}

function errorObservation(code: string, summary: Record<string, unknown> = {}): Observation {
  return { outcome: 'error', errorCode: code, resultSummary: summary }
}

function outputSummary(output: unknown): Record<string, unknown> {
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return {}
  const record = output as Record<string, unknown>
  const summary: Record<string, unknown> = {}
  for (const key of ['contentType', 'sha256', 'byteSize', 'width', 'height']) {
    const value = record[key]
    if (typeof value === 'string' || typeof value === 'number') summary[key] = value
  }
  return summary
}

function classifySubmit(outcome: SubmitOutcome): Observation {
  if (outcome.kind === 'accepted') {
    return { outcome: 'ok', resultSummary: { executionId: outcome.executionId, status: 'accepted' } }
  }
  if (outcome.kind === 'conflict') {
    return errorObservation(outcome.code, { status: 'conflict' })
  }
  if (outcome.kind === 'rate_limited') {
    return errorObservation('RATE_LIMITED', { status: 'rate_limited', httpStatus: 429 })
  }
  if (outcome.kind === 'rejected') {
    return errorObservation(outcome.code, { status: 'rejected', httpStatus: outcome.status })
  }
  return errorObservation('SUBMIT_AMBIGUOUS', { status: outcome.reason })
}

function classifyLookup(outcome: LookupOutcome): Observation {
  if (outcome.kind === 'found') {
    return {
      outcome: 'ok',
      resultSummary: {
        executionId: outcome.execution.executionId,
        status: outcome.execution.status,
        progress: outcome.execution.progress,
        usageId: outcome.execution.usageId,
      },
    }
  }
  if (outcome.kind === 'authoritative-not-accepted') {
    return { outcome: 'ok', resultSummary: { status: 'not_accepted', httpStatus: outcome.status } }
  }
  if (outcome.kind === 'not-found') {
    return errorObservation('LOOKUP_NOT_FOUND', { status: 'not_found', httpStatus: outcome.status })
  }
  if (outcome.kind === 'unknown') return errorObservation('LOOKUP_UNAVAILABLE', { status: 'unknown' })
  return errorObservation('LOOKUP_INVALID', { status: 'invalid' })
}

function classifyGet(outcome: GetOutcome): Observation {
  if (outcome.kind === 'found') {
    const execution = outcome.execution
    return {
      outcome: 'ok',
      resultSummary: {
        executionId: execution.executionId,
        status: execution.status,
        progress: execution.progress,
        usageId: execution.usageId,
        ...outputSummary(execution.output),
      },
    }
  }
  if (outcome.kind === 'not_found') {
    return errorObservation('EXECUTION_NOT_FOUND', { status: 'not_found', httpStatus: 404 })
  }
  return errorObservation(outcome.code, {
    status: 'error',
    ...(outcome.status === null ? {} : { httpStatus: outcome.status }),
  })
}

function classifyCancel(outcome: CancelOutcome): Observation {
  if (outcome.kind === 'accepted' || outcome.kind === 'not_found') {
    return { outcome: 'ok', resultSummary: { status: outcome.kind } }
  }
  return errorObservation(outcome.code, { status: 'error' })
}

function classifyEvents(outcome: EventsOutcome): Observation {
  if (outcome.kind === 'events') {
    return { outcome: 'ok', resultSummary: { status: 'events', count: outcome.events.length } }
  }
  return errorObservation(outcome.code, { status: 'error' })
}

function classifyRenew(outcome: RenewOutcome): Observation {
  if (outcome.kind === 'renewed') return { outcome: 'ok', resultSummary: { status: 'renewed' } }
  return errorObservation(outcome.code, { status: 'error' })
}

function classifyUsage(outcome: UsageOutcome): Observation {
  if (outcome.kind === 'found') {
    return {
      outcome: 'ok',
      resultSummary: { usageId: outcome.usage.usageId, status: outcome.usage.state },
    }
  }
  return errorObservation(outcome.code, { status: 'error' })
}

export class TaskMediaGateway {
  constructor(
    private readonly identity: IdentityService,
    private readonly observability?: ObservabilityRecorder,
  ) {}

  private config() {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    return config
  }

  private client(task: TaskRecord): PlatformMediaClient {
    const config = this.config()
    const platform = resolveApiConfig(process.env).platform
    const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute', 'media.worker'])].filter(
      (scope) => scope.length > 0,
    )
    return new PlatformMediaClient({
      baseUrl: platform.baseUrl,
      timeoutMs: platform.timeoutMs,
      authorization: () =>
        createServiceToken(config, {
          ownerNamespace: task.ownerNamespace,
          actorId: task.createdByUserId,
          scope: scopes.join(' '),
        }).token,
    })
  }

  private contextOf(task: TaskRecord, traceId: string): PlatformContext {
    const config = this.config()
    return {
      clientId: config.clientId,
      environment: config.environment ?? '',
      tenantId: config.tenantId,
      namespace: task.ownerNamespace,
      actorId: task.createdByUserId,
      traceId,
    }
  }

  private callerOf(task: TaskRecord, traceId = task.traceId): MediaCaller {
    return { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId, traceId }
  }

  private requestOf(task: TaskRecord): TaskRequest {
    return taskRequestOf(task.requestJson)
  }

  private frameRequest(task: TaskRecord, attemptNumber: number, expiresAt: Date): FrameRequestV2 {
    const request = this.requestOf(task)
    const context = this.contextOf(task, task.traceId)
    return {
      contractVersion: MP003_CONTRACT.version,
      operation: 'media.frame',
      context,
      idempotencyKey: task.intentKey,
      assetVersionId: task.sourceVersionId,
      transfer: {
        readGrants: [
          {
            role: 'source',
            url: `${GRANT_HOST}/source/${encodeURIComponent(task.sourceVersionId)}?task=${encodeURIComponent(task.id)}`,
            expiresAt: expiresAt.toISOString(),
            sha256: task.sourceSha256,
            byteSize: task.sourceByteSize,
            objectVersion: task.sourceObjectVersion,
          },
        ],
        writeGrant: {
          url: `${GRANT_HOST}/output/${encodeURIComponent(task.id)}/${attemptNumber}`,
          expiresAt: expiresAt.toISOString(),
          maxBytes: request.write.maxBytes,
          contentType: request.write.contentType,
        },
      },
      selection: request.selection,
      output: request.output,
    }
  }

  async probeSource(input: {
    readonly ownerNamespace: string
    readonly userId: string
    readonly traceId: string
    readonly assetVersionId: string
    readonly source: ReadGrantV3
  }): Promise<ProbeOutcomeV3> {
    const config = this.config()
    const platform = resolveApiConfig(process.env).platform
    const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute', 'media.worker'])].filter(
      (scope) => scope.length > 0,
    )
    const client = new PlatformMediaClient({
      baseUrl: platform.baseUrl,
      timeoutMs: platform.timeoutMs,
      authorization: () =>
        createServiceToken(config, {
          ownerNamespace: input.ownerNamespace,
          actorId: input.userId,
          scope: scopes.join(' '),
        }).token,
    })
    const request: ProbeRequestV3 = {
      contractVersion: '0.3.0',
      context: {
        clientId: config.clientId,
        environment: config.environment ?? '',
        tenantId: config.tenantId,
        namespace: input.ownerNamespace,
        actorId: input.userId,
        traceId: input.traceId,
      },
      assetVersionId: input.assetVersionId,
      source: input.source,
    }
    return client.probeMediaV3(request)
  }

  private async observeExternal<T>(
    task: TaskRecord,
    action: string,
    call: () => Promise<T>,
    classify: (result: T) => Observation,
  ): Promise<T> {
    const started = Date.now()
    try {
      const result = await call()
      await this.recordExternal(task, action, started, classify(result))
      return result
    } catch (error) {
      await this.recordExternal(task, action, started, errorObservation(errorCodeOf(error)))
      throw error
    }
  }

  private async recordExternal(
    task: TaskRecord,
    action: string,
    started: number,
    observation: Observation,
  ): Promise<void> {
    if (!this.observability) return
    await this.observability.record({
      scope: {
        workspaceId: task.workspaceId,
        ownerNamespace: task.ownerNamespace,
        workbench: task.workbench,
        projectId: task.projectId,
      },
      traceId: task.traceId,
      category: 'external_request',
      action,
      outcome: observation.outcome,
      actorId: task.createdByUserId,
      resourceType: 'task',
      resourceId: task.id,
      resourceVersion: task.version,
      requestDigest: task.requestDigest,
      resultSummary: observation.resultSummary ?? {},
      ...(observation.errorCode === undefined ? {} : { errorCode: observation.errorCode }),
      durationMs: Math.max(0, Date.now() - started),
    })
  }

  async submit(task: TaskRecord, attemptNumber: number, now: Date): Promise<SubmitOutcome> {
    return this.observeExternal(
      task,
      'platform.submit',
      async () => {
        if (task.authorizationState !== 'active' || task.authorizationExpiresAt.getTime() <= now.getTime()) {
          const code =
            task.authorizationState === 'revoked' ? 'AUTHORIZATION_REVOKED' : 'AUTHORIZATION_EXPIRED'
          return { kind: 'rejected', status: 400, code, retryable: false } as SubmitOutcome
        }
        return this.client(task).submit(this.frameRequest(task, attemptNumber, task.authorizationExpiresAt))
      },
      classifySubmit,
    )
  }

  async lookup(task: TaskRecord): Promise<LookupOutcome> {
    const request: LookupRequestV2 = {
      contractVersion: MP003_CONTRACT.version,
      operation: 'media.frame',
      context: this.contextOf(task, task.traceId),
      idempotencyKey: task.intentKey,
    }
    return this.observeExternal(
      task,
      'platform.lookup',
      () => this.client(task).lookup(request),
      classifyLookup,
    )
  }

  async get(task: TaskRecord): Promise<GetOutcome> {
    return this.observeExternal(
      task,
      'platform.get',
      async () => {
        if (task.executionId === null) {
          return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false } as GetOutcome
        }
        return this.client(task).getExecution(task.executionId, this.callerOf(task), this.tenantId())
      },
      classifyGet,
    )
  }

  async cancel(task: TaskRecord): Promise<CancelOutcome> {
    return this.observeExternal(
      task,
      'platform.cancel',
      async () => {
        if (task.executionId === null) return { kind: 'not_found' } as CancelOutcome
        return this.client(task).cancelExecution(task.executionId, this.callerOf(task), this.tenantId())
      },
      classifyCancel,
    )
  }

  async events(task: TaskRecord, after: number): Promise<EventsOutcome> {
    return this.observeExternal(
      task,
      'platform.events',
      async () => {
        if (task.executionId === null) return { kind: 'events', events: [] } as EventsOutcome
        return this.client(task).listEvents(task.executionId, after, this.callerOf(task), this.tenantId())
      },
      classifyEvents,
    )
  }

  async renew(task: TaskRecord, expiresAt: Date, attemptNumber: number): Promise<RenewOutcome> {
    return this.observeExternal(
      task,
      'platform.renew',
      async () => {
        if (task.executionId === null) {
          return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false } as RenewOutcome
        }
        const request = this.frameRequest(task, attemptNumber, expiresAt)
        return this.client(task).renewExecution(
          task.executionId,
          { context: request.context, transfer: request.transfer },
          this.callerOf(task),
          this.tenantId(),
        )
      },
      classifyRenew,
    )
  }

  async usage(task: TaskRecord): Promise<UsageOutcome> {
    return this.observeExternal(
      task,
      'platform.usage',
      async () => {
        if (task.usageId === null) {
          return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false } as UsageOutcome
        }
        return this.client(task).getUsage(task.usageId, this.callerOf(task), this.tenantId())
      },
      classifyUsage,
    )
  }

  async usageDetail(task: TaskRecord): Promise<ReturnType<PlatformMediaClient['getUsageDetail']>> {
    if (task.usageId === null) return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false }
    return this.client(task).getUsageDetail(task.usageId, this.callerOf(task), this.tenantId())
  }

  private tenantId(): string {
    return this.config().tenantId
  }
}
