import { randomUUID } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { sha256Hex } from '../popost/canonical.ts'
import { requirePopostEngine } from '../popost/license.ts'
import type { PopostPlatformService } from '../popost/platform.service.ts'
import type { PlaybackView } from '../popost/views.ts'
import { RemakePlanDatabaseService } from './database.service.ts'
import { RemakePlanError } from './errors.ts'
import { RemakePlanPlatformService } from './platform.service.ts'
import { parseRunRequestBody, type RunRequestInput } from './policy.ts'
import { RemakePlanRenderer } from './renderer.service.ts'
import { REMAKE_TEMPLATE, runPlanDigest, runRequestHash } from './snapshot.ts'
import type {
  RemakePlanHttpScope,
  RemakePlanRecord,
  RemakePlanVersionRecord,
  RemakeRunKind,
  RemakeRunRecord,
} from './types.ts'
import { runView } from './views.ts'

function pendingManifest(
  kind: RemakeRunKind,
  engine: RemakeRunRecord['engine'],
  snapshotDigest: string,
  planDigest: string,
): Record<string, unknown> {
  return {
    format: kind === 'preview' ? 'optisensus.remake-preview@1' : 'optisensus.remake-export@1',
    version: 1,
    app: 'infinite-canvas',
    kind,
    engine,
    template: REMAKE_TEMPLATE,
    snapshotDigest,
    planDigest,
  }
}

function errorOf(error: unknown): { code: string; message: string } {
  if (error instanceof RemakePlanError) return { code: error.code, message: error.message }
  if (error instanceof Error && error.message.length > 0) {
    return { code: 'REMAKE_PLAN_RENDER_FAILED', message: error.message.slice(0, 320) }
  }
  return { code: 'REMAKE_PLAN_RENDER_FAILED', message: '复刻渲染失败，请稍后重试' }
}

function buildRunningRecord(input: {
  planScope: RemakeRunRecord['scope']
  planId: string
  version: RemakePlanVersionRecord
  kind: RemakeRunKind
  parsed: RunRequestInput
  requestHash: string
  userId: string
}): RemakeRunRecord {
  const now = new Date().toISOString()
  const planDigest = runPlanDigest({
    snapshotDigest: input.version.snapshotDigest,
    engine: input.parsed.engine,
    kind: input.kind,
  })
  return {
    id: `rmr_${randomUUID()}`,
    scope: input.planScope,
    planId: input.planId,
    version: input.version.version,
    requestKey: input.parsed.requestKey,
    requestHash: input.requestHash,
    kind: input.kind,
    engine: input.parsed.engine,
    status: 'running',
    attempt: 1,
    cancelRequested: false,
    snapshotDigest: input.version.snapshotDigest,
    planDigest,
    outputVersionId: null,
    outputSha256: null,
    outputBytes: null,
    fileName: null,
    contentType: null,
    manifest: pendingManifest(input.kind, input.parsed.engine, input.version.snapshotDigest, planDigest),
    review: null,
    errorCode: null,
    errorMessage: null,
    startedAt: now,
    completedAt: null,
    createdByUserId: input.userId,
    createdAt: now,
    updatedAt: now,
  }
}

@Injectable()
export class RemakePlanRunsService implements OnModuleInit {
  private readonly controllers = new Map<string, AbortController>()

  constructor(
    @Inject(RemakePlanDatabaseService) private readonly database: RemakePlanDatabaseService,
    @Inject(RemakePlanPlatformService) private readonly platform: RemakePlanPlatformService,
    @Inject(RemakePlanRenderer) private readonly renderer: RemakePlanRenderer,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const store = await this.database.store()
      await store.markInFlightInterrupted(new Date())
    } catch {
      // 未配置画布数据库时跳过启动中断标记。
    }
  }

  private scopeOnly(scope: RemakePlanHttpScope) {
    return {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: scope.projectId,
    }
  }

  async playbackFor(scope: RemakePlanHttpScope, record: RemakeRunRecord): Promise<PlaybackView | undefined> {
    if (record.status !== 'succeeded' || record.outputVersionId === null) return undefined
    try {
      return await this.platform.assets.playback(
        this.platform.assets.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId }),
        record.outputVersionId,
      )
    } catch {
      return undefined
    }
  }

  async views(scope: RemakePlanHttpScope, records: readonly RemakeRunRecord[]) {
    const out: ReturnType<typeof runView>[] = []
    for (const record of records) out.push(runView(record, await this.playbackFor(scope, record)))
    return out
  }

  async list(scope: RemakePlanHttpScope, planId: string) {
    const store = await this.database.store()
    const plan = await store.findPlan(this.scopeOnly(scope), planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    return this.views(scope, await store.listRuns(this.scopeOnly(scope), planId))
  }

  async get(scope: RemakePlanHttpScope, planId: string, runId: string) {
    const store = await this.database.store()
    const record = await store.findRun(this.scopeOnly(scope), planId, runId)
    if (!record) throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_FOUND', '复刻运行记录不存在或无权访问')
    return runView(record, await this.playbackFor(scope, record))
  }

  private async persistAttemptOutcome(input: {
    store: Awaited<ReturnType<RemakePlanDatabaseService['store']>>
    scope: RemakeRunRecord['scope']
    planId: string
    record: RemakeRunRecord
    attempt: number
    caller: ReturnType<PopostPlatformService['callerOf']>
    outcome: Awaited<ReturnType<RemakePlanRenderer['render']>>
  }): Promise<RemakeRunRecord> {
    const uploaded = await this.platform.assets.uploadOutput(
      input.caller,
      input.outcome.bytes,
      input.outcome.fileName,
      input.outcome.contentType,
    )
    await this.platform.assets.acquireHold(
      input.caller,
      uploaded.version.versionId,
      `remake:${input.record.id}`,
    )
    const saved = await input.store.completeRunGuarded(input.scope, input.record.id, input.attempt, {
      status: 'succeeded',
      outputVersionId: uploaded.version.versionId,
      outputSha256: sha256Hex(input.outcome.bytes),
      outputBytes: input.outcome.bytes.length,
      fileName: input.outcome.fileName,
      contentType: input.outcome.contentType,
      manifest: input.outcome.manifest,
      review: input.outcome.review,
    })
    return saved ?? (await input.store.findRun(input.scope, input.planId, input.record.id)) ?? input.record
  }

  private async executeAttempt(input: {
    scope: RemakePlanHttpScope
    plan: RemakePlanRecord
    version: RemakePlanVersionRecord
    record: RemakeRunRecord
    attempt: number
  }): Promise<RemakeRunRecord> {
    const store = await this.database.store()
    const scope = this.scopeOnly(input.scope)
    const key = `${input.record.id}:${input.attempt}`
    const controller = new AbortController()
    this.controllers.set(key, controller)
    const caller = this.platform.assets.callerOf({
      ownerNamespace: input.scope.ownerNamespace,
      userId: input.scope.userId,
    })
    try {
      const outcome = await this.renderer.render({
        scope: input.scope,
        runId: input.record.id,
        kind: input.record.kind,
        engine: input.record.engine,
        snapshot: input.version.snapshot,
        snapshotDigest: input.record.snapshotDigest,
        planDigest: input.record.planDigest,
        speechEvidence: input.plan.analysis?.sound.speech ?? null,
        voiceAudit: input.plan.analysis?.sound.voiceAudit ?? null,
        actor: { ownerNamespace: input.scope.ownerNamespace, userId: input.scope.userId },
        signal: controller.signal,
      })
      if (controller.signal.aborted) {
        return (await store.findRun(scope, input.plan.id, input.record.id)) ?? input.record
      }
      return await this.persistAttemptOutcome({
        store,
        scope,
        planId: input.plan.id,
        record: input.record,
        attempt: input.attempt,
        caller,
        outcome,
      })
    } catch (error) {
      if (controller.signal.aborted) {
        return (await store.findRun(scope, input.plan.id, input.record.id)) ?? input.record
      }
      const failure = errorOf(error)
      const saved = await store.completeRunGuarded(scope, input.record.id, input.attempt, {
        status: 'failed',
        errorCode: failure.code,
        errorMessage: failure.message,
      })
      return saved ?? (await store.findRun(scope, input.plan.id, input.record.id)) ?? input.record
    } finally {
      this.controllers.delete(key)
    }
  }

  private async reused(
    scope: RemakePlanHttpScope,
    planId: string,
    existing: RemakeRunRecord,
    requestHash: string,
  ) {
    if (existing.requestHash !== requestHash) {
      throw new RemakePlanError('REMAKE_PLAN_RUN_REQUEST_CONFLICT', '运行请求标识与已有记录冲突')
    }
    return {
      status: 200,
      body: { status: 'ok', reused: true, run: await this.get(scope, planId, existing.id) },
    }
  }

  async create(scope: RemakePlanHttpScope, planId: string, kind: RemakeRunKind, body: unknown) {
    const input: RunRequestInput = parseRunRequestBody(body)
    requirePopostEngine(input.engine)
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    const version = await store.findVersion(planScope, planId, input.version ?? plan.latestVersion)
    if (!version) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划版本不存在')
    const requestHash = runRequestHash({
      snapshotDigest: version.snapshotDigest,
      engine: input.engine,
      kind,
      version: version.version,
    })
    const existing = await store.findRunByRequestKey(planScope, planId, input.requestKey)
    if (existing) return this.reused(scope, planId, existing, requestHash)
    const record = buildRunningRecord({
      planScope,
      planId,
      version,
      kind,
      parsed: input,
      requestHash,
      userId: scope.userId,
    })
    let stored: RemakeRunRecord
    try {
      stored = await store.createRun(record)
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const raced = await store.findRunByRequestKey(planScope, planId, input.requestKey)
      if (!raced) throw error
      return this.reused(scope, planId, raced, requestHash)
    }
    if (input.async) {
      void this.executeAttempt({ scope, plan, version, record: stored, attempt: 1 })
      return { status: 202, body: { status: 'ok', reused: false, run: runView(stored) } }
    }
    const completed = await this.executeAttempt({ scope, plan, version, record: stored, attempt: 1 })
    return {
      status: 201,
      body: {
        status: 'ok',
        reused: false,
        run: runView(completed, await this.playbackFor(scope, completed)),
      },
    }
  }

  async cancel(scope: RemakePlanHttpScope, planId: string, runId: string) {
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const run = await store.findRun(planScope, planId, runId)
    if (!run) throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_FOUND', '复刻运行记录不存在或无权访问')
    if (run.status === 'cancelled')
      return { status: 200, body: { status: 'ok', replayed: true, run: runView(run) } }
    const updated = await store.transitionRunStatus(planScope, runId, ['queued', 'running'], {
      status: 'cancelled',
      cancelRequested: true,
      errorCode: 'REMAKE_PLAN_CANCELLED',
      errorMessage: '复刻运行已取消，迟到结果不会覆盖记录',
      completedAt: new Date(),
    })
    if (!updated) throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_CANCELLABLE', '当前运行已结束，无法取消')
    const controller = this.controllers.get(`${run.id}:${run.attempt}`)
    controller?.abort()
    return { status: 200, body: { status: 'ok', replayed: false, run: runView(updated) } }
  }

  async recover(scope: RemakePlanHttpScope, planId: string, runId: string) {
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    const run = await store.findRun(planScope, planId, runId)
    if (!run) throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_FOUND', '复刻运行记录不存在或无权访问')
    requirePopostEngine(run.engine)
    const version = await store.findVersion(planScope, planId, run.version)
    if (!version) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划版本不存在')
    const nextAttempt = run.attempt + 1
    const restarted = await store.transitionRunStatus(planScope, runId, ['interrupted', 'failed'], {
      status: 'running',
      attempt: nextAttempt,
      cancelRequested: false,
      errorCode: null,
      errorMessage: null,
      startedAt: new Date(),
      completedAt: null,
    })
    if (!restarted) throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_RETRYABLE', '当前运行记录不可恢复重试')
    const completed = await this.executeAttempt({
      scope,
      plan,
      version,
      record: restarted,
      attempt: nextAttempt,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        run: runView(completed, await this.playbackFor(scope, completed)),
      },
    }
  }

  async downloadGrant(scope: RemakePlanHttpScope, planId: string, runId: string) {
    const store = await this.database.store()
    const record = await store.findRun(this.scopeOnly(scope), planId, runId)
    if (!record) throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_FOUND', '复刻运行记录不存在或无权访问')
    if (
      record.status !== 'succeeded' ||
      record.outputVersionId === null ||
      record.outputSha256 === null ||
      record.outputBytes === null ||
      record.fileName === null ||
      record.contentType === null
    ) {
      throw new RemakePlanError('REMAKE_PLAN_RUN_NOT_READY', '请先完成成功的预览或导出结果')
    }
    const grant = await this.platform.assets.transferGrant(
      this.platform.assets.callerOf({ ownerNamespace: scope.ownerNamespace, userId: scope.userId }),
      record.outputVersionId,
    )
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
