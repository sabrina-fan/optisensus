import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { isIdentifier } from './access-policy.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetKernel, type AssetContext } from './asset-kernel.js'
import { normalizedContentType } from './asset-views.js'
import { IdentityService } from './identity.service.js'
import { IdentityConfigError } from './identity-config.js'
import type { ProbeRequestV3, ProbeResultV3 } from './mp-003-contract.js'
import { PlatformMediaClient } from './mp-003-client.js'
import { validDateText, validHttpsUrl } from './mp-003-validation-common.js'
import { currentTraceId } from './observability-context.js'
import { resolveApiConfig } from './platform-readiness.js'
import {
  REMAKE_MAX_OUTPUT_BYTES,
  REMAKE_OUTPUT_CONTENT_TYPE,
  mapRemakeTime,
  parseRemakeFrameBody,
  parseRemakeImportBody,
  remakeDurationSeconds,
  validateRemakeOutput,
  validateRemakeProbe,
} from './remake-domain.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import type { RemakeFrameRecord, RemakeReferenceRecord, RemakeScope, RemakeStore } from './remake-store.js'
import { createServiceToken } from './service-token.js'
import { TaskService, type TaskRoute } from './task.service.js'

export type RemakeRoute = TaskRoute

type TaskSnapshot = {
  readonly status: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly output: unknown
}

const TASK_STATUS_PATTERN = /^[a-z_]{1,32}$/u
const RETRY_POLICY = {
  maxAttempts: 3,
  baseDelayMs: 0,
  maxDelayMs: 0,
  retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
} as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function taskSnapshotOf(response: AccessResult, expectedStatus: number): TaskSnapshot {
  if (response.status !== expectedStatus && !(expectedStatus === 201 && response.status === 200)) {
    throw new Error(`取帧任务响应状态异常: ${response.status}`)
  }
  const body = response.body
  if (!isRecord(body) || body.status !== 'ok' || !isRecord(body.task)) {
    throw new Error('取帧任务响应缺少 task')
  }
  const task = body.task
  const status = task.status
  if (typeof status !== 'string' || !TASK_STATUS_PATTERN.test(status)) {
    throw new Error('取帧任务状态无效')
  }
  const executionId = task.executionId
  const usageId = task.usageId
  if (executionId !== null && executionId !== undefined && typeof executionId !== 'string') {
    throw new Error('取帧任务执行编号无效')
  }
  if (usageId !== null && usageId !== undefined && typeof usageId !== 'string') {
    throw new Error('取帧任务计量编号无效')
  }
  return {
    status,
    executionId: typeof executionId === 'string' ? executionId : null,
    usageId: typeof usageId === 'string' ? usageId : null,
    output: task.output ?? null,
  }
}

function probeView(probe: ProbeResultV3): Record<string, unknown> {
  return {
    assetVersionId: probe.assetVersionId,
    sourceObjectVersion: probe.sourceObjectVersion,
    width: probe.width,
    height: probe.height,
    codedWidth: probe.codedWidth,
    codedHeight: probe.codedHeight,
    rotation: probe.rotation,
    firstPts: probe.firstPts,
    durationPts: probe.durationPts,
    timeBaseNumerator: probe.timeBaseNumerator,
    timeBaseDenominator: probe.timeBaseDenominator,
    frameRateNumerator: probe.frameRateNumerator,
    frameRateDenominator: probe.frameRateDenominator,
    endConfirmed: probe.endConfirmed,
    ...(probe.endReason === undefined ? {} : { endReason: probe.endReason }),
    hasAudio: probe.hasAudio,
    videoCodec: probe.videoCodec,
    ...(probe.audioCodec === undefined ? {} : { audioCodec: probe.audioCodec }),
    formatName: probe.formatName,
  }
}

function referenceView(reference: RemakeReferenceRecord): Record<string, unknown> {
  return {
    id: reference.id,
    assetId: reference.assetId,
    sourceVersionId: reference.sourceVersionId,
    sourceObjectVersion: reference.sourceObjectVersion,
    sha256: reference.sha256,
    byteSize: reference.byteSize,
    contentType: reference.contentType,
    fileName: reference.fileName,
    durationSeconds: remakeDurationSeconds(reference.probe) ?? null,
    probe: probeView(reference.probe),
    createdAt: reference.createdAt,
  }
}

function timingViewOf(value: unknown): {
  pointSeconds: string | null
  durationSeconds: string | null
  selection: unknown
} {
  if (!isRecord(value)) return { pointSeconds: null, durationSeconds: null, selection: null }
  return {
    pointSeconds: typeof value.pointSeconds === 'string' ? value.pointSeconds : null,
    durationSeconds: typeof value.durationSeconds === 'string' ? value.durationSeconds : null,
    selection: value.selection ?? null,
  }
}

function frameView(frame: RemakeFrameRecord): Record<string, unknown> {
  const timing = timingViewOf(frame.selectionJson)
  return {
    id: frame.id,
    referenceId: frame.referenceId,
    requestKey: frame.requestKey,
    status: frame.status,
    requestedSeconds: frame.requestedTime,
    pointSeconds: timing.pointSeconds,
    durationSeconds: timing.durationSeconds,
    selection: timing.selection,
    taskId: frame.taskId,
    intentKey: frame.intentKey,
    taskStatus: frame.taskStatus,
    executionId: frame.executionId,
    usageId: frame.usageId,
    error: frame.errorJson,
    basis: frame.resultJson,
    createdAt: frame.createdAt,
    updatedAt: frame.updatedAt,
    verifiedAt: frame.verifiedAt,
  }
}

function scopeOf(context: AssetContext): RemakeScope {
  return {
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    projectId: context.project.id,
    workbench: 'ic',
  }
}

@Injectable()
export class RemakeService {
  private readonly kernel: AssetKernel

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) accessDatabase: AccessDatabaseService,
    @Inject(AssetDatabaseService) assetDatabase: AssetDatabaseService,
    @Inject(RemakeDatabaseService) private readonly database: RemakeDatabaseService,
    @Inject(TaskService) private readonly tasks: TaskService,
  ) {
    this.kernel = new AssetKernel(identity, accessDatabase, assetDatabase)
  }

  private async contextOf(route: RemakeRoute, action: string, writable: boolean): Promise<AssetContext> {
    const context = await this.kernel.requireProject(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
      },
      action,
    )
    if (context.entitlement.workbench !== 'ic') {
      this.kernel.guard.deny(
        action,
        'remake_workbench_forbidden',
        this.kernel.logFields(context, context.project.id),
        {
          code: 'REMAKE_WORKBENCH_FORBIDDEN',
          message: '视频复刻仅属于无限画布工作台',
          status: 403,
        },
      )
    }
    if (writable) this.kernel.requireWrite(context, action)
    return context
  }

  private fail(
    action: string,
    context: AssetContext,
    fields: Readonly<Record<string, unknown>>,
    failure: {
      readonly code: string
      readonly message: string
      readonly status: number
      readonly reason: string
    },
  ): never {
    return this.kernel.guard.deny(
      action,
      failure.reason,
      { ...this.kernel.logFields(context, context.project.id), ...fields },
      { code: failure.code, message: failure.message, status: failure.status },
    )
  }

  private audit(action: string, context: AssetContext, fields: Readonly<Record<string, unknown>>): void {
    this.kernel.guard.log('remake.audit', {
      outcome: 'ok',
      action,
      ...this.kernel.logFields(context, context.project.id),
      ...fields,
    })
  }

  private mediaClient(caller: { ownerNamespace: string; actorId: string }): PlatformMediaClient {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    const platform = resolveApiConfig(process.env).platform
    const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute'])].filter(
      (scope) => scope.length > 0,
    )
    return new PlatformMediaClient({
      baseUrl: platform.baseUrl,
      timeoutMs: platform.timeoutMs,
      authorization: () =>
        createServiceToken(config, {
          ownerNamespace: caller.ownerNamespace,
          actorId: caller.actorId,
          scope: scopes.join(' '),
        }).token,
    })
  }

  private platformContext(context: AssetContext, traceId: string): ProbeRequestV3['context'] {
    const config = this.identity.serviceJwtConfig()
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    return {
      clientId: config.clientId,
      environment: config.environment ?? '',
      tenantId: config.tenantId,
      namespace: context.entitlement.ownerNamespace,
      actorId: context.userId,
      traceId,
    }
  }

  private async requireReference(
    store: RemakeStore,
    context: AssetContext,
    referenceId: string,
    action: string,
  ): Promise<RemakeReferenceRecord> {
    const reference = isIdentifier(referenceId)
      ? await store.findReference(scopeOf(context), referenceId)
      : null
    if (!reference) {
      this.fail(
        action,
        context,
        { referenceId },
        {
          code: 'REMAKE_REFERENCE_NOT_FOUND',
          message: '参考片不存在或无权访问',
          status: 404,
          reason: 'reference_not_found',
        },
      )
    }
    return reference
  }

  private lockedProbe(
    action: string,
    context: AssetContext,
    reference: RemakeReferenceRecord,
  ): ProbeResultV3 {
    const checked = validateRemakeProbe(reference.probe, {
      sourceVersionId: reference.sourceVersionId,
      sourceObjectVersion: reference.sourceObjectVersion,
    })
    if (!checked.ok) {
      this.fail(
        action,
        context,
        { referenceId: reference.id },
        {
          code: checked.code,
          message:
            checked.code === 'REMAKE_SOURCE_INDETERMINATE'
              ? '参考片结束位置未确认，无法锁定显示帧'
              : '参考片探测结果异常，未生成依据',
          status: checked.status,
          reason: checked.reason,
        },
      )
    }
    return checked.probe
  }

  async importReference(route: RemakeRoute, body: unknown): Promise<AccessResult> {
    const action = 'import_remake_reference'
    const context = await this.contextOf(route, action, true)
    const input = this.kernel.parseBody(parseRemakeImportBody(body), context, action)
    const store = await this.database.store()
    const scope = scopeOf(context)
    const existing = await store.findReferenceBySource(scope, input.assetId, input.versionId)
    if (existing) {
      this.audit(action, context, {
        referenceId: existing.id,
        assetId: existing.assetId,
        sourceVersionId: existing.sourceVersionId,
        replayed: true,
      })
      return { status: 200, body: { status: 'ok', replayed: true, reference: referenceView(existing) } }
    }
    const asset = await this.kernel.loadAsset(context, input.assetId, action)
    await this.kernel.requireAssetAccess(context, asset, action, true)
    const link = await context.assetStore.versionLinkByPlatformId(
      input.versionId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    if (!link || link.assetId !== asset.id) {
      this.fail(
        action,
        context,
        { assetId: asset.id, versionId: input.versionId },
        {
          code: 'REMAKE_SOURCE_NOT_FOUND',
          message: '参考片源版本不存在或无权访问',
          status: 404,
          reason: 'source_version_not_found',
        },
      )
    }
    const contentType = normalizedContentType(link.contentType)
    if (!contentType.startsWith('video/')) {
      this.fail(
        action,
        context,
        { assetId: asset.id, versionId: link.platformVersionId },
        {
          code: 'REMAKE_SOURCE_NOT_VIDEO',
          message: '仅视频素材可作为参考片',
          status: 422,
          reason: 'source_not_video',
        },
      )
    }
    const caller = this.kernel.caller(context)
    const platformVersion = await context.platform.getVersion(caller, link.platformVersionId)
    if (platformVersion.status !== 'ready') {
      this.fail(
        action,
        context,
        { assetId: asset.id, versionId: link.platformVersionId },
        {
          code: 'REMAKE_SOURCE_UNAVAILABLE',
          message: '参考片源版本不可用',
          status: 409,
          reason: 'source_version_unavailable',
        },
      )
    }
    if (
      platformVersion.sha256 !== link.sha256 ||
      platformVersion.byteSize !== link.byteSize ||
      normalizedContentType(platformVersion.contentType) !== contentType
    ) {
      this.fail(
        action,
        context,
        { assetId: asset.id, versionId: link.platformVersionId },
        {
          code: 'REMAKE_SOURCE_MISMATCH',
          message: '参考片源版本与登记信息不一致',
          status: 422,
          reason: 'source_version_mismatch',
        },
      )
    }
    const sourceObjectVersion = link.platformVersionId
    const grant = await context.platform.issueReadGrant(caller, link.platformVersionId, 'transfer')
    const grantValid =
      grant.purpose === 'transfer' &&
      grant.versionId === link.platformVersionId &&
      grant.method === 'GET' &&
      validHttpsUrl(grant.url) &&
      validDateText(grant.expiresAt)
    if (!grantValid) {
      this.fail(
        action,
        context,
        { assetId: asset.id, versionId: link.platformVersionId },
        {
          code: 'REMAKE_PLATFORM_GRANT_INVALID',
          message: '中台读取授权异常，未生成依据',
          status: 502,
          reason: 'platform_grant_invalid',
        },
      )
    }
    const traceId = currentTraceId() ?? randomUUID()
    const probeRequest: ProbeRequestV3 = {
      contractVersion: '0.3.0',
      context: this.platformContext(context, traceId),
      assetVersionId: link.platformVersionId,
      source: {
        role: 'source',
        url: grant.url,
        expiresAt: grant.expiresAt,
        sha256: link.sha256,
        byteSize: link.byteSize,
        objectVersion: sourceObjectVersion,
      },
    }
    const outcome = await this.mediaClient(caller).probeMediaV3(probeRequest)
    if (outcome.kind !== 'found') {
      const rejected =
        outcome.status !== null && outcome.status >= 400 && outcome.status < 500 && outcome.status !== 429
      this.fail(
        action,
        context,
        {
          assetId: asset.id,
          versionId: link.platformVersionId,
          platformStatus: outcome.status,
        },
        rejected
          ? {
              code: 'REMAKE_SOURCE_PROBE_REJECTED',
              message: '参考片探测被中台拒绝，未生成依据',
              status: 422,
              reason: 'platform_probe_rejected',
            }
          : {
              code: 'REMAKE_PROBE_UNAVAILABLE',
              message: '参考片探测服务不可用，请稍后重试',
              status: 503,
              reason: 'platform_probe_unavailable',
            },
      )
    }
    const checkedProbe = validateRemakeProbe(outcome.value, {
      sourceVersionId: link.platformVersionId,
      sourceObjectVersion,
    })
    if (!checkedProbe.ok) {
      this.fail(
        action,
        context,
        { assetId: asset.id, versionId: link.platformVersionId },
        {
          code: checkedProbe.code,
          message:
            checkedProbe.code === 'REMAKE_SOURCE_INDETERMINATE'
              ? '参考片结束位置未确认，未生成依据'
              : '参考片探测结果异常，未生成依据',
          status: checkedProbe.status,
          reason: checkedProbe.reason,
        },
      )
    }
    const now = new Date().toISOString()
    const created = await store.createReference({
      id: `rr_${randomUUID()}`,
      ...scope,
      assetId: asset.id,
      sourceVersionId: link.platformVersionId,
      sourceObjectVersion,
      sha256: link.sha256,
      byteSize: link.byteSize,
      contentType,
      fileName: link.fileName,
      probe: checkedProbe.probe,
      createdByUserId: context.userId,
      createdAt: now,
    })
    this.audit(action, context, {
      referenceId: created.record.id,
      assetId: created.record.assetId,
      sourceVersionId: created.record.sourceVersionId,
      sourceObjectVersion: created.record.sourceObjectVersion,
      replayed: !created.created,
    })
    return {
      status: created.created ? 201 : 200,
      body: {
        status: 'ok',
        replayed: !created.created,
        reference: referenceView(created.record),
      },
    }
  }

  async listReferences(route: RemakeRoute): Promise<AccessResult> {
    const action = 'list_remake_references'
    const context = await this.contextOf(route, action, false)
    const store = await this.database.store()
    const references = await store.listReferences(scopeOf(context))
    return {
      status: 200,
      body: { status: 'ok', references: references.map(referenceView) },
    }
  }

  async getReference(route: RemakeRoute, referenceId: string): Promise<AccessResult> {
    const action = 'get_remake_reference'
    const context = await this.contextOf(route, action, false)
    const store = await this.database.store()
    const reference = await this.requireReference(store, context, referenceId, action)
    return { status: 200, body: { status: 'ok', reference: referenceView(reference) } }
  }

  private async verifyLockedSource(
    action: string,
    context: AssetContext,
    reference: RemakeReferenceRecord,
  ): Promise<void> {
    const fields = { referenceId: reference.id, assetId: reference.assetId }
    const asset = await this.kernel.loadAsset(context, reference.assetId, action)
    await this.kernel.requireAssetAccess(context, asset, action, true)
    const link = await context.assetStore.versionLinkByPlatformId(
      reference.sourceVersionId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    if (!link || link.assetId !== reference.assetId) {
      this.fail(
        action,
        context,
        { ...fields, sourceVersionId: reference.sourceVersionId },
        {
          code: 'REMAKE_SOURCE_UNAVAILABLE',
          message: '参考片源版本不可用',
          status: 409,
          reason: 'source_version_unavailable',
        },
      )
    }
    if (
      link.sha256 !== reference.sha256 ||
      link.byteSize !== reference.byteSize ||
      normalizedContentType(link.contentType) !== reference.contentType
    ) {
      this.fail(
        action,
        context,
        { ...fields, sourceVersionId: reference.sourceVersionId },
        {
          code: 'REMAKE_SOURCE_MISMATCH',
          message: '参考片源版本与锁定信息不一致',
          status: 409,
          reason: 'source_version_mismatch',
        },
      )
    }
    const platformVersion = await context.platform.getVersion(
      this.kernel.caller(context),
      reference.sourceVersionId,
    )
    if (platformVersion.status !== 'ready') {
      this.fail(
        action,
        context,
        { ...fields, sourceVersionId: reference.sourceVersionId },
        {
          code: 'REMAKE_SOURCE_UNAVAILABLE',
          message: '参考片源版本不可用',
          status: 409,
          reason: 'source_version_not_ready',
        },
      )
    }
    if (
      platformVersion.sha256 !== reference.sha256 ||
      platformVersion.byteSize !== reference.byteSize ||
      normalizedContentType(platformVersion.contentType) !== reference.contentType
    ) {
      this.fail(
        action,
        context,
        { ...fields, sourceVersionId: reference.sourceVersionId },
        {
          code: 'REMAKE_SOURCE_MISMATCH',
          message: '参考片源版本与锁定信息不一致',
          status: 409,
          reason: 'source_version_mismatch',
        },
      )
    }
  }

  private async syncFrame(
    action: string,
    context: AssetContext,
    store: RemakeStore,
    reference: RemakeReferenceRecord,
    probe: ProbeResultV3,
    frame: RemakeFrameRecord,
    snapshot: TaskSnapshot,
  ): Promise<RemakeFrameRecord> {
    const now = new Date()
    const base = {
      taskStatus: snapshot.status,
      executionId: snapshot.executionId ?? frame.executionId,
      usageId: snapshot.usageId ?? frame.usageId,
    }
    if (snapshot.status === 'succeeded') {
      const mapped = mapRemakeTime(probe, frame.requestedTime)
      const checked = mapped.ok
        ? validateRemakeOutput(snapshot.output, {
            source: {
              sourceVersionId: reference.sourceVersionId,
              sourceObjectVersion: reference.sourceObjectVersion,
              sourceSha256: reference.sha256,
              sourceByteSize: reference.byteSize,
              probe,
            },
            mapping: mapped.mapping,
          })
        : { ok: false as const, reason: mapped.code.toLowerCase() }
      if (checked.ok) {
        const updated = await store.updatePendingFrame(
          scopeOf(context),
          reference.id,
          frame.id,
          {
            ...base,
            status: 'ready',
            resultJson: checked.basis,
            errorJson: null,
            verifiedAt: now.toISOString(),
          },
          now,
        )
        if (!updated) {
          this.fail(
            action,
            context,
            { referenceId: reference.id, frameId: frame.id },
            {
              code: 'REMAKE_FRAME_NOT_FOUND',
              message: '取帧记录不存在或无权访问',
              status: 404,
              reason: 'frame_not_found',
            },
          )
        }
        this.audit(action, context, {
          referenceId: reference.id,
          frameId: updated.id,
          status: updated.status,
          taskId: updated.taskId,
        })
        return updated
      }
      const rejected = await store.updatePendingFrame(
        scopeOf(context),
        reference.id,
        frame.id,
        {
          ...base,
          status: 'rejected',
          resultJson: null,
          errorJson: {
            code: 'REMAKE_FRAME_OUTPUT_INVALID',
            message: '取帧结果校验失败，未生成依据',
            reason: checked.reason,
          },
          verifiedAt: null,
        },
        now,
      )
      if (!rejected) {
        this.fail(
          action,
          context,
          { referenceId: reference.id, frameId: frame.id },
          {
            code: 'REMAKE_FRAME_NOT_FOUND',
            message: '取帧记录不存在或无权访问',
            status: 404,
            reason: 'frame_not_found',
          },
        )
      }
      this.audit(action, context, {
        referenceId: reference.id,
        frameId: rejected.id,
        status: rejected.status,
        taskId: rejected.taskId,
      })
      return rejected
    }
    if (snapshot.status === 'failed' || snapshot.status === 'cancelled') {
      const rejected = await store.updatePendingFrame(
        scopeOf(context),
        reference.id,
        frame.id,
        {
          ...base,
          status: 'rejected',
          resultJson: null,
          errorJson: {
            code: 'REMAKE_FRAME_TASK_FAILED',
            message: '取帧任务未完成，未生成依据',
            reason: snapshot.status,
          },
          verifiedAt: null,
        },
        now,
      )
      if (!rejected) {
        this.fail(
          action,
          context,
          { referenceId: reference.id, frameId: frame.id },
          {
            code: 'REMAKE_FRAME_NOT_FOUND',
            message: '取帧记录不存在或无权访问',
            status: 404,
            reason: 'frame_not_found',
          },
        )
      }
      this.audit(action, context, {
        referenceId: reference.id,
        frameId: rejected.id,
        status: rejected.status,
        taskId: rejected.taskId,
      })
      return rejected
    }
    const updated = await store.updatePendingFrame(
      scopeOf(context),
      reference.id,
      frame.id,
      {
        ...base,
        status: 'pending',
        resultJson: null,
        errorJson: null,
        verifiedAt: null,
      },
      now,
    )
    if (!updated) {
      this.fail(
        action,
        context,
        { referenceId: reference.id, frameId: frame.id },
        {
          code: 'REMAKE_FRAME_NOT_FOUND',
          message: '取帧记录不存在或无权访问',
          status: 404,
          reason: 'frame_not_found',
        },
      )
    }
    return updated
  }

  async createFrame(route: RemakeRoute, referenceId: string, body: unknown): Promise<AccessResult> {
    const action = 'create_remake_frame'
    const context = await this.contextOf(route, action, true)
    const input = this.kernel.parseBody(parseRemakeFrameBody(body), context, action)
    const store = await this.database.store()
    const scope = scopeOf(context)
    const reference = await this.requireReference(store, context, referenceId, action)
    const probe = this.lockedProbe(action, context, reference)
    const mapped = mapRemakeTime(probe, input.timeSeconds)
    if (!mapped.ok) {
      this.fail(
        action,
        context,
        { referenceId: reference.id },
        {
          code: mapped.code,
          message:
            mapped.code === 'REMAKE_TIME_OUT_OF_RANGE'
              ? '指定时间点超出参考片可判定范围'
              : '指定时间点格式无效',
          status: mapped.status,
          reason: mapped.reason,
        },
      )
    }
    const mapping = mapped.mapping
    const requestKey = input.requestKey ?? `req_${randomUUID()}`
    const existing = await store.findFrameByRequestKey(scope, reference.id, requestKey)
    if (existing) {
      if (existing.requestedTime !== mapping.requestedSeconds) {
        this.fail(
          action,
          context,
          { referenceId: reference.id, requestKey },
          {
            code: 'REMAKE_REQUEST_CONFLICT',
            message: '请求键已用于其他时间点，请使用新的请求键',
            status: 409,
            reason: 'request_key_conflict',
          },
        )
      }
      return {
        status: 200,
        body: { status: 'ok', replayed: true, frame: frameView(existing) },
      }
    }
    await this.verifyLockedSource(action, context, reference)
    const frameId = `rfb_${randomUUID()}`
    const intentKey = `remake-frame-${reference.id}-${requestKey}`
    const taskBody = {
      contractVersion: '0.2.0',
      intentKey,
      taskKind: 'remake_frame',
      operation: 'media.frame',
      source: {
        assetId: reference.assetId,
        versionId: reference.sourceVersionId,
        sha256: reference.sha256,
        byteSize: reference.byteSize,
        objectVersion: reference.sourceObjectVersion,
        authorizationExpiresAt: new Date(Date.now() + 300_000).toISOString(),
        width: probe.width,
        height: probe.height,
      },
      selection: mapping.selection,
      output: { format: 'png', sizing: { mode: 'source' } },
      write: { contentType: REMAKE_OUTPUT_CONTENT_TYPE, maxBytes: REMAKE_MAX_OUTPUT_BYTES },
      retryPolicy: RETRY_POLICY,
      requiresApproval: false,
    }
    const createdTask = await this.tasks.createTask(route, taskBody)
    const initialTask = this.taskSnapshot(createdTask, 201, action, context)
    const now = new Date().toISOString()
    const created = await store.createFrame({
      id: frameId,
      referenceId: reference.id,
      ...scope,
      requestKey,
      requestedTime: mapping.requestedSeconds,
      selectionJson: {
        selection: mapping.selection,
        requestedSeconds: mapping.requestedSeconds,
        pointSeconds: mapping.pointSeconds,
        durationSeconds: mapping.durationSeconds,
        timeBase: mapping.timeBase,
      },
      requestJson: taskBody,
      status: 'pending',
      taskId: this.taskIdOf(createdTask, action, context),
      intentKey,
      taskStatus: initialTask.status,
      executionId: initialTask.executionId,
      usageId: initialTask.usageId,
      resultJson: null,
      errorJson: null,
      createdByUserId: context.userId,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    if (!created.created) {
      if (created.record.requestedTime !== mapping.requestedSeconds) {
        this.fail(
          action,
          context,
          { referenceId: reference.id, requestKey },
          {
            code: 'REMAKE_REQUEST_CONFLICT',
            message: '请求键已用于其他时间点，请使用新的请求键',
            status: 409,
            reason: 'request_key_conflict',
          },
        )
      }
      return {
        status: 200,
        body: { status: 'ok', replayed: true, frame: frameView(created.record) },
      }
    }
    const reconciled = await this.tasks.reconcileTask(route, created.record.taskId)
    const snapshot = this.taskSnapshot(reconciled, 200, action, context)
    const synced = await this.syncFrame(action, context, store, reference, probe, created.record, snapshot)
    return { status: 201, body: { status: 'ok', replayed: false, frame: frameView(synced) } }
  }

  private taskIdOf(response: AccessResult, action: string, context: AssetContext): string {
    const body = response.body
    if (!isRecord(body) || !isRecord(body.task) || typeof body.task.id !== 'string') {
      this.fail(
        action,
        context,
        {},
        {
          code: 'REMAKE_TASK_FAILED',
          message: '取帧任务响应异常',
          status: 502,
          reason: 'task_response_invalid',
        },
      )
    }
    return body.task.id
  }

  private taskSnapshot(
    response: AccessResult,
    expectedStatus: number,
    action: string,
    context: AssetContext,
  ): TaskSnapshot {
    try {
      return taskSnapshotOf(response, expectedStatus)
    } catch {
      this.fail(
        action,
        context,
        {},
        {
          code: 'REMAKE_TASK_FAILED',
          message: '取帧任务响应异常',
          status: 502,
          reason: 'task_response_invalid',
        },
      )
    }
  }

  async listFrames(route: RemakeRoute, referenceId: string): Promise<AccessResult> {
    const action = 'list_remake_frames'
    const context = await this.contextOf(route, action, false)
    const store = await this.database.store()
    const reference = await this.requireReference(store, context, referenceId, action)
    const frames = await store.listFrames(scopeOf(context), reference.id)
    return { status: 200, body: { status: 'ok', frames: frames.map(frameView) } }
  }

  async getFrame(route: RemakeRoute, referenceId: string, frameId: string): Promise<AccessResult> {
    const action = 'get_remake_frame'
    const context = await this.contextOf(route, action, false)
    const store = await this.database.store()
    const reference = await this.requireReference(store, context, referenceId, action)
    const frame = isIdentifier(frameId)
      ? await store.findFrame(scopeOf(context), reference.id, frameId)
      : null
    if (!frame) {
      this.fail(
        action,
        context,
        { referenceId: reference.id, frameId },
        {
          code: 'REMAKE_FRAME_NOT_FOUND',
          message: '取帧记录不存在或无权访问',
          status: 404,
          reason: 'frame_not_found',
        },
      )
    }
    return { status: 200, body: { status: 'ok', frame: frameView(frame) } }
  }

  async reconcileFrame(route: RemakeRoute, referenceId: string, frameId: string): Promise<AccessResult> {
    const action = 'reconcile_remake_frame'
    const context = await this.contextOf(route, action, true)
    const store = await this.database.store()
    const reference = await this.requireReference(store, context, referenceId, action)
    const frame = isIdentifier(frameId)
      ? await store.findFrame(scopeOf(context), reference.id, frameId)
      : null
    if (!frame) {
      this.fail(
        action,
        context,
        { referenceId: reference.id, frameId },
        {
          code: 'REMAKE_FRAME_NOT_FOUND',
          message: '取帧记录不存在或无权访问',
          status: 404,
          reason: 'frame_not_found',
        },
      )
    }
    if (frame.status !== 'pending') {
      return { status: 200, body: { status: 'ok', frame: frameView(frame) } }
    }
    const probe = this.lockedProbe(action, context, reference)
    const reconciled = await this.tasks.reconcileTask(route, frame.taskId)
    const snapshot = this.taskSnapshot(reconciled, 200, action, context)
    const synced = await this.syncFrame(action, context, store, reference, probe, frame, snapshot)
    return { status: 200, body: { status: 'ok', frame: frameView(synced) } }
  }
}
