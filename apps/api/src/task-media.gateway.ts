import { randomUUID } from 'node:crypto'
import { IdentityConfigError } from './identity-config.js'
import type { IdentityService } from './identity.service.js'
import {
  MP003_CONTRACT,
  type FrameRequestV2,
  type LookupOutcome,
  type LookupRequestV2,
  type PlatformContext,
} from './mp-003-contract.js'
import {
  PlatformMediaClient,
  type CancelOutcome,
  type EventsOutcome,
  type GetOutcome,
  type RenewOutcome,
  type SubmitOutcome,
  type MediaCaller,
} from './mp-003-client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'
import { taskRequestOf, type TaskRequest } from './task-policy.js'
import type { TaskRecord } from './task-records.js'

const GRANT_HOST = 'https://media-grants.optisensus.invalid'

export class TaskMediaGateway {
  constructor(private readonly identity: IdentityService) {}

  private client(task: TaskRecord): PlatformMediaClient {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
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
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    return {
      clientId: config.clientId,
      environment: config.environment ?? '',
      tenantId: config.tenantId,
      namespace: task.ownerNamespace,
      actorId: task.createdByUserId,
      traceId,
    }
  }

  private callerOf(task: TaskRecord, traceId = randomUUID()): MediaCaller {
    return { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId, traceId }
  }

  private requestOf(task: TaskRecord): TaskRequest {
    return taskRequestOf(task.requestJson)
  }

  private frameRequest(task: TaskRecord, attemptNumber: number, expiresAt: Date): FrameRequestV2 {
    const request = this.requestOf(task)
    const context = this.contextOf(task, randomUUID())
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

  async submit(task: TaskRecord, attemptNumber: number, now: Date): Promise<SubmitOutcome> {
    if (task.authorizationState !== 'active' || task.authorizationExpiresAt.getTime() <= now.getTime()) {
      const code = task.authorizationState === 'revoked' ? 'AUTHORIZATION_REVOKED' : 'AUTHORIZATION_EXPIRED'
      return { kind: 'rejected', status: 400, code, retryable: false }
    }
    return this.client(task).submit(this.frameRequest(task, attemptNumber, task.authorizationExpiresAt))
  }

  async lookup(task: TaskRecord): Promise<LookupOutcome> {
    const request: LookupRequestV2 = {
      contractVersion: MP003_CONTRACT.version,
      operation: 'media.frame',
      context: this.contextOf(task, randomUUID()),
      idempotencyKey: task.intentKey,
    }
    return this.client(task).lookup(request)
  }

  async get(task: TaskRecord): Promise<GetOutcome> {
    if (task.executionId === null) return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false }
    return this.client(task).getExecution(task.executionId, this.callerOf(task), this.tenantId())
  }

  async cancel(task: TaskRecord): Promise<CancelOutcome> {
    if (task.executionId === null) return { kind: 'not_found' }
    return this.client(task).cancelExecution(task.executionId, this.callerOf(task), this.tenantId())
  }

  async events(task: TaskRecord, after: number): Promise<EventsOutcome> {
    if (task.executionId === null) return { kind: 'events', events: [] }
    return this.client(task).listEvents(task.executionId, after, this.callerOf(task), this.tenantId())
  }

  async renew(task: TaskRecord, expiresAt: Date, attemptNumber: number): Promise<RenewOutcome> {
    if (task.executionId === null) return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false }
    const request = this.frameRequest(task, attemptNumber, expiresAt)
    return this.client(task).renewExecution(
      task.executionId,
      { context: request.context, transfer: request.transfer },
      this.callerOf(task),
      this.tenantId(),
    )
  }

  async usage(task: TaskRecord): Promise<ReturnType<PlatformMediaClient['getUsage']>> {
    if (task.usageId === null) return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false }
    return this.client(task).getUsage(task.usageId, this.callerOf(task), this.tenantId())
  }

  async usageDetail(task: TaskRecord): Promise<ReturnType<PlatformMediaClient['getUsageDetail']>> {
    if (task.usageId === null) return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false }
    return this.client(task).getUsageDetail(task.usageId, this.callerOf(task), this.tenantId())
  }

  private tenantId(): string {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    return config.tenantId
  }
}
