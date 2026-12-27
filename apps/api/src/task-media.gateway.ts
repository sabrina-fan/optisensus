import { AccessError } from './access-policy.js'
import { issuePlatformWriteGrant } from './asset-preview-write-platform.js'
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
import { displaySelectionPoint } from './media-clock.js'
import {
  probeTaskSource,
  probeTaskVersion,
  taskAssetsClient,
  taskContextOf,
  taskMediaClient,
  taskProbeContext,
  type TaskProbeSourceInput,
  type TaskProbeTarget,
  type TaskProbeVersionInput,
} from './task-media-probe.js'
import type { ObservabilityRecorder } from './observability-recorder.js'
import { taskRequestOf, type TaskRequest } from './task-policy.js'
import type { TaskRecord } from './task-records.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'
import {
  classifyCancel,
  classifyEvents,
  classifyGet,
  classifyLookup,
  classifyRenew,
  classifySubmit,
  classifyUsage,
  errorCodeOf,
  errorObservation,
  type Observation,
} from './task-media-observation.js'

type FrameGrants = {
  readonly readGrant: FrameRequestV2['transfer']['readGrants'][number]
  readonly writeGrant: FrameRequestV2['transfer']['writeGrant']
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

  submitLeaseMs(): number {
    // 一次派发按顺序申请读、写授权，可选探测，再提交执行。
    return 4 * platformRequestTimeoutMs(resolveApiConfig(process.env).platform) + 5_000
  }

  cancelLeaseMs(): number {
    return platformRequestTimeoutMs(resolveApiConfig(process.env).platform) + 5_000
  }

  private client(task: TaskRecord): PlatformMediaClient {
    return taskMediaClient(this.config(), {
      ownerNamespace: task.ownerNamespace,
      actorId: task.createdByUserId,
    })
  }

  private contextOf(task: TaskRecord, traceId: string): PlatformContext {
    return taskContextOf(this.config(), task, traceId)
  }

  private callerOf(task: TaskRecord, traceId = task.traceId): MediaCaller {
    return { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId, traceId }
  }

  private requestOf(task: TaskRecord): TaskRequest {
    return taskRequestOf(task.requestJson)
  }

  private async frameGrants(task: TaskRecord): Promise<FrameGrants> {
    const request = this.requestOf(task)
    const caller = { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId }
    const platform = taskAssetsClient(this.identity.serviceJwtConfig())
    const read = await platform.issueReadGrant(caller, task.sourceVersionId, 'transfer')
    if (
      read.versionId !== task.sourceVersionId ||
      read.method !== 'GET' ||
      read.url.length === 0 ||
      read.expiresAt.length === 0
    ) {
      throw new AccessError(
        'PLATFORM_RESPONSE_INVALID',
        '中台响应异常，请稍后重试',
        502,
        'frame_read_grant_invalid',
      )
    }
    const write = await issuePlatformWriteGrant(platform, caller, {
      contentType: request.write.contentType,
      maxBytes: request.write.maxBytes,
      retentionClass: 'result',
    })
    if (
      write.method !== 'PUT' ||
      write.url.length === 0 ||
      write.expiresAt.length === 0 ||
      write.maxBytes !== request.write.maxBytes ||
      write.contentType.trim().toLowerCase() !== request.write.contentType
    ) {
      throw new AccessError(
        'PLATFORM_RESPONSE_INVALID',
        '中台响应异常，请稍后重试',
        502,
        'frame_write_grant_invalid',
      )
    }
    return {
      readGrant: {
        role: 'source',
        url: read.url,
        expiresAt: read.expiresAt,
        sha256: task.sourceSha256,
        byteSize: task.sourceByteSize,
        objectVersion: task.sourceObjectVersion,
      },
      writeGrant: {
        url: write.url,
        expiresAt: write.expiresAt,
        maxBytes: write.maxBytes,
        contentType: request.write.contentType,
      },
    }
  }

  private async platformSelection(
    task: TaskRecord,
    source: FrameGrants['readGrant'],
  ): Promise<TaskRequest['selection']> {
    const request = this.requestOf(task)
    const selection = request.selection
    if (selection.strategy !== 'timestamp' || request.frameContext === undefined) return selection
    const outcome = await this.probeSource({
      ownerNamespace: task.ownerNamespace,
      userId: task.createdByUserId,
      traceId: task.traceId,
      assetVersionId: task.sourceVersionId,
      source,
    })
    if (outcome.kind !== 'found') {
      if (outcome.retryable) {
        throw new AccessError('PLATFORM_UNAVAILABLE', '中台服务暂不可用，请稍后重试', 503, outcome.code)
      }
      throw new AccessError(
        'PLATFORM_PROBE_INVALID',
        '无法确认源首帧偏移，拒绝按绝对时间取帧',
        422,
        outcome.code,
      )
    }
    const converted = displaySelectionPoint(selection.point, outcome.value)
    if (converted === undefined) {
      throw new AccessError(
        'PLATFORM_REQUEST_INVALID',
        '取帧时间点无法换算为展示时间',
        422,
        'frame_selection_unrepresentable',
      )
    }
    return { ...selection, point: converted }
  }

  private frameRequest(
    task: TaskRecord,
    grants: FrameGrants,
    selection: TaskRequest['selection'],
  ): FrameRequestV2 {
    const request = this.requestOf(task)
    return {
      contractVersion: MP003_CONTRACT.version,
      operation: 'media.frame',
      context: this.contextOf(task, task.traceId),
      idempotencyKey: task.intentKey,
      assetVersionId: task.sourceVersionId,
      transfer: {
        readGrants: [grants.readGrant],
        writeGrant: grants.writeGrant,
      },
      selection,
      output: request.output,
    }
  }

  private probeContext(input: TaskProbeTarget): PlatformContext {
    return taskProbeContext(this.config(), input)
  }

  async probeSource(input: TaskProbeSourceInput): Promise<ProbeOutcomeV3> {
    const caller = { ownerNamespace: input.ownerNamespace, actorId: input.userId }
    return probeTaskSource({
      media: taskMediaClient(this.config(), caller),
      caller,
      context: this.probeContext(input),
      assetVersionId: input.assetVersionId,
      readGrant: input.source,
    })
  }

  async probeVersion(input: TaskProbeVersionInput): Promise<ProbeOutcomeV3> {
    const caller = { ownerNamespace: input.ownerNamespace, actorId: input.userId }
    return probeTaskVersion({
      platform: taskAssetsClient(this.identity.serviceJwtConfig()),
      media: taskMediaClient(this.config(), caller),
      caller,
      context: this.probeContext(input),
      assetVersionId: input.assetVersionId,
      sha256: input.sha256,
      byteSize: input.byteSize,
      objectVersion: input.objectVersion,
      ...(input.purpose === undefined ? {} : { purpose: input.purpose }),
    })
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

  async submit(task: TaskRecord, _attemptNumber: number, now: Date): Promise<SubmitOutcome> {
    return this.observeExternal(
      task,
      'platform.submit',
      async () => {
        if (task.authorizationState !== 'active' || task.authorizationExpiresAt.getTime() <= now.getTime()) {
          const code =
            task.authorizationState === 'revoked' ? 'AUTHORIZATION_REVOKED' : 'AUTHORIZATION_EXPIRED'
          return { kind: 'rejected', status: 400, code, retryable: false } as SubmitOutcome
        }
        try {
          const grants = await this.frameGrants(task)
          const selection = await this.platformSelection(task, grants.readGrant)
          return await this.client(task).submit(this.frameRequest(task, grants, selection))
        } catch (error) {
          if (!(error instanceof AccessError)) throw error
          if (error.status >= 500) {
            return { kind: 'ambiguous', reason: 'unavailable' } as SubmitOutcome
          }
          return {
            kind: 'rejected',
            status: error.status,
            code: error.code,
            retryable: false,
          } as SubmitOutcome
        }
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

  async renew(task: TaskRecord, _expiresAt: Date, _attemptNumber: number): Promise<RenewOutcome> {
    return this.observeExternal(
      task,
      'platform.renew',
      async () => {
        if (task.executionId === null) {
          return { kind: 'error', status: 404, code: 'NOT_FOUND', retryable: false } as RenewOutcome
        }
        try {
          const grants = await this.frameGrants(task)
          const request = this.frameRequest(task, grants, this.requestOf(task).selection)
          return await this.client(task).renewExecution(
            task.executionId,
            { context: request.context, transfer: request.transfer },
            this.callerOf(task),
            this.tenantId(),
          )
        } catch (error) {
          if (!(error instanceof AccessError)) throw error
          return {
            kind: 'error',
            status: error.status,
            code: error.code,
            retryable: error.status === 503,
          } as RenewOutcome
        }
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
