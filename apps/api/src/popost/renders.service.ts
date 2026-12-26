import { renderSpeechOrders } from './speech-orders.ts'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { sha256Hex } from './canonical.ts'
import { PopostDatabaseService } from './database.service.ts'
import { PopostError } from './errors.ts'
import type { PopostHttpScope } from './http-support.ts'
import { ownerScopeOf } from './http-support.ts'
import { requirePopostEngine } from './license.ts'
import { PopostPlatformService } from './platform.service.ts'
import { parsePreviewBody, parseRenderBody, type RenderRequestInput } from './policy.ts'
import { PopostRenderer, type RenderOutcome } from './renderer.service.ts'
import { POPOST_TEMPLATE, popostPlanDigest, renderRequestHash } from './snapshot.ts'
import type { PopostStore } from './store.ts'
import type {
  PopostEngineId,
  PopostOwnerScope,
  PopostRenderKind,
  PopostRenderRecord,
  PopostVersionRecord,
} from './types.ts'
import { renderView, type PlaybackView } from './views.ts'

type RenderContext = { scope: PopostHttpScope; store: PopostStore }

function pendingManifest(
  kind: PopostRenderKind,
  engine: PopostEngineId,
  snapshotDigest: string,
  planDigest: string,
): Record<string, unknown> {
  return {
    format: kind === 'preview' ? 'optisensus.popost-preview@1' : 'optisensus.popost-export@1',
    version: 1,
    app: 'infinite-canvas',
    speechOrders: [],
    kind,
    engine,
    template: POPOST_TEMPLATE,
    snapshotDigest,
    planDigest,
  }
}

function failureOf(error: unknown): PopostError {
  if (error instanceof PopostError) return error
  if (error instanceof Error && error.message.length > 0) {
    return new PopostError('POPOST_RENDER_FAILED', error.message.slice(0, 400))
  }
  return new PopostError('POPOST_RENDER_FAILED', '沙箱渲染失败，请稍后重试')
}

@Injectable()
export class PopostRendersService {
  constructor(
    @Inject(PopostDatabaseService) private readonly database: PopostDatabaseService,
    @Inject(PopostPlatformService) private readonly platform: PopostPlatformService,
    @Inject(PopostRenderer) private readonly renderer: PopostRenderer,
  ) {}

  private callerOf(scope: PopostHttpScope) {
    return this.platform.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId })
  }

  async playbackFor(scope: PopostHttpScope, record: PopostRenderRecord): Promise<PlaybackView | undefined> {
    if (record.status !== 'succeeded' || record.outputVersionId === null) return undefined
    try {
      return await this.platform.playback(this.callerOf(scope), record.outputVersionId)
    } catch {
      return undefined
    }
  }

  async views(
    scope: PopostHttpScope,
    records: readonly PopostRenderRecord[],
  ): Promise<ReturnType<typeof renderView>[]> {
    const views: ReturnType<typeof renderView>[] = []
    for (const record of records) {
      views.push(renderView(record, await this.playbackFor(scope, record)))
    }
    return views
  }

  async list(scope: PopostHttpScope, popostId: string) {
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const project = await store.findProject(owner, popostId)
    if (!project) throw new PopostError('POPOST_PROJECT_NOT_FOUND', '场景工程不存在或无权访问')
    return this.views(scope, await store.listRenders(owner, popostId))
  }

  async get(scope: PopostHttpScope, popostId: string, renderId: string) {
    const store = await this.database.store()
    const record = await store.findRender(ownerScopeOf(scope), popostId, renderId)
    if (!record) throw new PopostError('POPOST_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    return renderView(record, await this.playbackFor(scope, record))
  }

  private async execute(
    context: RenderContext,
    record: PopostRenderRecord,
    version: PopostVersionRecord,
  ): Promise<PopostRenderRecord> {
    const owner = ownerScopeOf(context.scope)
    const caller = this.callerOf(context.scope)
    const orders = renderSpeechOrders(record, async (manifest) => {
      await context.store.updateRender(owner, record.id, { manifest })
    })
    let outcome: RenderOutcome | undefined
    try {
      outcome = await this.renderer.render({
        kind: record.kind,
        engine: record.engine,
        name: version.snapshot.name,
        spec: version.snapshot.spec,
        snapshotDigest: record.snapshotDigest,
        planDigest: record.planDigest,
        recordId: record.id,
        orders,
        actor: { ownerNamespace: context.scope.ownerNamespace, userId: context.scope.userId },
        scope: context.scope,
      })
      const uploaded = await this.platform.uploadOutput(
        caller,
        outcome.bytes,
        outcome.fileName,
        outcome.contentType,
      )
      await this.platform.acquireHold(caller, uploaded.version.versionId, `popost:${record.id}`)
      return await context.store.updateRender(owner, record.id, {
        status: 'succeeded',
        outputVersionId: uploaded.version.versionId,
        outputSha256: sha256Hex(outcome.bytes),
        outputBytes: outcome.bytes.length,
        fileName: outcome.fileName,
        contentType: outcome.contentType,
        manifest: outcome.manifest,
        errorCode: null,
        errorMessage: null,
      })
    } catch (error) {
      const failure = failureOf(error)
      await context.store.updateRender(owner, record.id, {
        status: 'failed',
        ...(outcome === undefined ? {} : { manifest: orders.manifest(outcome.manifest) }),
        errorCode: failure.code,
        errorMessage: failure.message,
      })
      throw failure
    }
  }

  private async reused(
    scope: PopostHttpScope,
    popostId: string,
    existing: PopostRenderRecord,
    requestHash: string,
  ) {
    if (existing.requestHash !== requestHash) {
      throw new PopostError('POPOST_RENDER_REQUEST_CONFLICT', '渲染请求标识与已有记录冲突')
    }
    return {
      status: 200,
      body: { status: 'ok', reused: true, render: await this.get(scope, popostId, existing.id) },
    }
  }

  private pendingRecord(input: {
    scope: PopostOwnerScope
    popostId: string
    version: PopostVersionRecord
    requestKey: string
    requestHash: string
    kind: PopostRenderKind
    engine: PopostEngineId
    planDigest: string
    userId: string
  }): PopostRenderRecord {
    const now = new Date().toISOString()
    return {
      id: `ppr_${randomUUID()}`,
      scope: input.scope,
      popostId: input.popostId,
      version: input.version.version,
      requestKey: input.requestKey,
      requestHash: input.requestHash,
      kind: input.kind,
      engine: input.engine,
      status: 'pending',
      attempt: 1,
      snapshotDigest: input.version.snapshotDigest,
      planDigest: input.planDigest,
      outputVersionId: null,
      outputSha256: null,
      outputBytes: null,
      fileName: null,
      contentType: null,
      manifest: pendingManifest(input.kind, input.engine, input.version.snapshotDigest, input.planDigest),
      errorCode: null,
      errorMessage: null,
      createdByUserId: input.userId,
      createdAt: now,
      updatedAt: now,
    }
  }

  private async targetVersion(
    store: PopostStore,
    owner: PopostOwnerScope,
    popostId: string,
    requested: number | null,
  ): Promise<PopostVersionRecord> {
    const project = await store.findProject(owner, popostId)
    if (!project) throw new PopostError('POPOST_PROJECT_NOT_FOUND', '场景工程不存在或无权访问')
    const version = await store.findVersion(owner, popostId, requested ?? project.latestVersion)
    if (!version) throw new PopostError('POPOST_PROJECT_NOT_FOUND', '场景工程版本不存在或无权访问')
    return version
  }

  private async createOrReuse(
    store: PopostStore,
    owner: PopostOwnerScope,
    popostId: string,
    input: { requestKey: string; record: PopostRenderRecord; requestHash: string },
  ): Promise<{ stored?: PopostRenderRecord; existing?: PopostRenderRecord }> {
    try {
      return { stored: await store.createRender(input.record) }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const raced = await store.findRenderByRequestKey(owner, popostId, input.requestKey)
      if (!raced) throw error
      return { existing: raced }
    }
  }

  async create(scope: PopostHttpScope, popostId: string, kind: PopostRenderKind, body: unknown) {
    const input: RenderRequestInput = kind === 'preview' ? parsePreviewBody(body) : parseRenderBody(body)
    requirePopostEngine(input.engine)
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const version = await this.targetVersion(store, owner, popostId, input.version)
    const requestHash = renderRequestHash({
      snapshotDigest: version.snapshotDigest,
      engine: input.engine,
      kind,
    })
    const existing = await store.findRenderByRequestKey(owner, popostId, input.requestKey)
    if (existing) return this.reused(scope, popostId, existing, requestHash)
    const planDigest = popostPlanDigest({
      snapshotDigest: version.snapshotDigest,
      engine: input.engine,
      kind,
    })
    const record = this.pendingRecord({
      scope: owner,
      popostId,
      version,
      requestKey: input.requestKey,
      requestHash,
      kind,
      engine: input.engine,
      planDigest,
      userId: scope.userId,
    })
    const outcome = await this.createOrReuse(store, owner, popostId, {
      requestKey: input.requestKey,
      record,
      requestHash,
    })
    if (outcome.existing) return this.reused(scope, popostId, outcome.existing, requestHash)
    const result = await this.execute({ scope, store }, outcome.stored!, version)
    return {
      status: 201,
      body: {
        status: 'ok',
        reused: false,
        render: renderView(result, await this.playbackFor(scope, result)),
      },
    }
  }

  async retry(scope: PopostHttpScope, popostId: string, renderId: string) {
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const record = await store.findRender(owner, popostId, renderId)
    if (!record) throw new PopostError('POPOST_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    if (record.status !== 'failed' || record.createdByUserId !== scope.userId) {
      throw new PopostError('POPOST_RENDER_NOT_RETRYABLE', '当前渲染记录不可重试')
    }
    // 旧版没有保存失联镜头的原键，不能拿当前配置推测并重发。
    if (
      record.manifest.speechOrders === undefined &&
      (record.errorCode === 'POPOST_SPEECH_FAILED' || record.errorCode === 'POPOST_TIMEOUT')
    ) {
      throw new PopostError('POPOST_RENDER_NOT_RETRYABLE', '旧记录缺少原语音请求标识，请先核对原单')
    }
    requirePopostEngine(record.engine)
    const version = await store.findVersion(owner, popostId, record.version)
    if (!version) throw new PopostError('POPOST_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    const prepared = await store.updateRender(owner, record.id, {
      status: 'pending',
      attempt: record.attempt + 1,
      errorCode: null,
      errorMessage: null,
    })
    const result = await this.execute({ scope, store }, prepared, version)
    return renderView(result, await this.playbackFor(scope, result))
  }

  async downloadGrant(scope: PopostHttpScope, popostId: string, renderId: string) {
    const store = await this.database.store()
    const record = await store.findRender(ownerScopeOf(scope), popostId, renderId)
    if (!record) throw new PopostError('POPOST_RENDER_NOT_FOUND', '渲染记录不存在或无权访问')
    if (
      record.status !== 'succeeded' ||
      record.outputVersionId === null ||
      record.outputSha256 === null ||
      record.outputBytes === null ||
      record.fileName === null ||
      record.contentType === null
    ) {
      throw new PopostError('POPOST_RENDER_NOT_READY', '请先完成成功的渲染结果')
    }
    const grant = await this.platform.transferGrant(this.callerOf(scope), record.outputVersionId)
    return {
      status: 200,
      body: {
        status: 'ok',
        grant: {
          url: grant.url,
          method: grant.method,
          expiresAt: grant.expiresAt,
          purpose: grant.purpose,
          versionId: grant.versionId,
          fileName: record.fileName,
          sha256: record.outputSha256,
          bytes: record.outputBytes,
          contentType: record.contentType,
        },
      },
    }
  }
}
