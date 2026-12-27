import { digestOf } from '../popost/canonical.ts'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { RemakeDatabaseService } from '../remake-database.service.js'
import { logBudgetReconcileFailure } from '../model-gateway-budget.ts'
import { validateRemakeProbe } from '../remake-domain.js'
import { RemakePlanAnalysisService } from './analysis.service.ts'
import { applyShotReview, updatePlanShots } from './controls.ts'
import { RemakePlanDatabaseService } from './database.service.ts'
import { RemakePlanError } from './errors.ts'
import { AnalysisWork, conflict, busy } from './acceptance.ts'
import {
  speechFailure,
  buildReanalysisVersion,
  buildInitialPlan,
  reservePlan,
  reconciledStatusOf,
} from './plan-builders.ts'
import { RemakePlanPlatformService } from './platform.service.ts'
import {
  parseAnalyzePlanBody,
  parseCreatePlanBody,
  parsePatchPlanBody,
  parseReviewShotBody,
} from './policy.ts'
import { RemakePlanRunsService } from './runs.service.ts'
import { planRequestHash, snapshotDigestOf } from './snapshot.ts'
import type {
  RemakePlanHttpScope,
  RemakePlanRecord,
  RemakePlanSnapshot,
  RemakePlanVersionRecord,
  RemakeShotPatch,
} from './types.ts'
import { detailView, planView } from './views.ts'
import { auditSpeechAnalysis } from './voice-audit.ts'

function optionalAnalysisArgs(input: {
  cuts?: readonly number[]
  depthJobId?: string | null
  speechProfileKey?: string
  ocrProfileKey?: string
  speechOptions?: Record<string, unknown>
}) {
  return {
    ...(input.cuts === undefined ? {} : { cuts: input.cuts }),
    ...(input.depthJobId === undefined ? {} : { depthJobId: input.depthJobId }),
    ...(input.speechProfileKey === undefined ? {} : { speechProfileKey: input.speechProfileKey }),
    ...(input.ocrProfileKey === undefined ? {} : { ocrProfileKey: input.ocrProfileKey }),
    ...(input.speechOptions === undefined ? {} : { speechOptions: input.speechOptions }),
  }
}

@Injectable()
export class RemakePlanService {
  constructor(
    @Inject(RemakePlanDatabaseService) private readonly database: RemakePlanDatabaseService,
    @Inject(RemakeDatabaseService) private readonly references: RemakeDatabaseService,
    @Inject(RemakePlanAnalysisService) private readonly analyzer: RemakePlanAnalysisService,
    @Inject(RemakePlanPlatformService) private readonly platform: RemakePlanPlatformService,
    @Inject(RemakePlanRunsService) private readonly runs: RemakePlanRunsService,
  ) {}

  private scopeOnly(scope: RemakePlanHttpScope) {
    return {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: scope.projectId,
    }
  }

  private async detailOf(
    scope: RemakePlanHttpScope,
    plan: RemakePlanRecord,
    chosen?: RemakePlanVersionRecord,
  ) {
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const versions = await store.listVersions(planScope, plan.id)
    const version = chosen ?? (await store.findVersion(planScope, plan.id, plan.latestVersion))
    if (!version) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划版本不存在')
    const runViews = await this.runs.views(scope, await store.listRuns(planScope, plan.id))
    return detailView({ plan, version, versions, runs: runViews })
  }

  private async loadLockedReference(scope: RemakePlanHttpScope, referenceId: string) {
    const refStore = await this.references.store()
    const reference = await refStore.findReference(this.scopeOnly(scope), referenceId)
    if (!reference) throw new RemakePlanError('REMAKE_REFERENCE_NOT_FOUND', '参考片不存在或无权访问')
    const checked = validateRemakeProbe(reference.probe, {
      sourceVersionId: reference.sourceVersionId,
      sourceObjectVersion: reference.sourceObjectVersion,
    })
    if (!checked.ok) {
      throw new RemakePlanError(
        checked.code === 'REMAKE_SOURCE_INDETERMINATE'
          ? 'REMAKE_SOURCE_INDETERMINATE'
          : 'REMAKE_MEDIA_INVALID',
        '参考片源探测异常，无法生成复刻分镜',
      )
    }
    return reference
  }

  async list(scope: RemakePlanHttpScope, referenceId?: string) {
    const store = await this.database.store()
    const plans = await store.listPlans(this.scopeOnly(scope), referenceId)
    return { status: 200, body: { status: 'ok', plans: plans.map(planView) } }
  }

  async detail(scope: RemakePlanHttpScope, planId: string) {
    const store = await this.database.store()
    const plan = await store.findPlan(this.scopeOnly(scope), planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, plan)) } }
  }

  async create(scope: RemakePlanHttpScope, body: unknown) {
    const input = parseCreatePlanBody(body)
    const planScope = this.scopeOnly(scope)
    const store = await this.database.store()
    const requestHash = planRequestHash(input)
    const existing = await store.findPlanByRequestKey(planScope, input.requestKey)
    if (existing && existing.requestHash !== requestHash) conflict()
    if (existing && !existing.acceptance?.initial) {
      return { status: 200, body: { status: 'ok', reused: true, ...(await this.detailOf(scope, existing)) } }
    }
    const reference = await this.loadLockedReference(scope, input.referenceId)
    const prepare = async (work?: AnalysisWork) => {
      const analyzed = await this.analyzer.analyzeReference({
        scope,
        reference,
        work,
        requireDepth: input.requireDepth,
        ...optionalAnalysisArgs(input),
      })
      const { plan, version } = buildInitialPlan({
        scope,
        planScope,
        reference,
        parsed: input,
        requestHash,
        analyzed,
        ...(work && { reserved: work.plan }),
      })
      if (work) await work.finish(version, plan)
      else
        try {
          await store.createPlanWithVersion(plan, version)
        } catch (error) {
          if (!isUniqueViolation(error)) throw error
          const raced = await store.findPlanByRequestKey(planScope, input.requestKey)
          if (!raced) throw error
          if (raced.requestHash !== requestHash) conflict()
          if (raced.acceptance?.initial) busy()
          return { status: 200, body: { status: 'ok', reused: true, ...(await this.detailOf(scope, raced)) } }
        }
      return {
        status: 201,
        body: { status: 'ok', reused: false, ...(await this.detailOf(scope, plan, version)) },
      }
    }
    if (!input.ocrProfileKey && !input.speechProfileKey) return prepare()
    const pending = existing ?? reservePlan(scope, planScope, input, requestHash)
    const work = await AnalysisWork.acquire(store, pending, scope, requestHash, !existing)
    return work.run(() => prepare(work))
  }

  private async resolveShotPatches(
    scope: RemakePlanHttpScope,
    patches: readonly RemakeShotPatch[] | undefined,
  ): Promise<RemakeShotPatch[] | undefined> {
    if (patches === undefined) return undefined
    const actor = scope
    const resolved: RemakeShotPatch[] = []
    for (const patch of patches) {
      if (patch.replacement === undefined || patch.replacement === null) {
        resolved.push(patch)
        continue
      }
      const verified = await this.platform.verifyReplacement(actor, patch.replacement)
      resolved.push({ ...patch, replacement: verified })
    }
    return resolved
  }

  async update(scope: RemakePlanHttpScope, planId: string, body: unknown) {
    const input = parsePatchPlanBody(body)
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    if (plan.latestVersion !== input.expectedVersion) {
      throw new RemakePlanError('REMAKE_PLAN_VERSION_CONFLICT', '复刻计划已更新，请刷新后再试')
    }
    const current = await store.findVersion(planScope, planId, plan.latestVersion)
    if (!current) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划版本不存在')
    const resolvedPatches = await this.resolveShotPatches(scope, input.shots)
    const nextName = input.name ?? plan.name
    const nextShots =
      resolvedPatches === undefined
        ? current.snapshot.shots
        : updatePlanShots(current.snapshot.shots, resolvedPatches)
    const nextSnapshot: RemakePlanSnapshot = {
      ...current.snapshot,
      name: nextName,
      ...(input.fontFamily === undefined ? {} : { fontFamily: input.fontFamily }),
      ...(input.audio === undefined ? {} : { audio: input.audio }),
      shots: nextShots,
    }
    const now = new Date().toISOString()
    const version: RemakePlanVersionRecord = {
      id: `rmv_${randomUUID()}`,
      scope: planScope,
      planId,
      version: current.version + 1,
      name: nextName,
      snapshot: nextSnapshot,
      snapshotDigest: snapshotDigestOf(nextSnapshot),
      createdByUserId: scope.userId,
      createdAt: now,
    }
    const updated = await store.appendVersion({
      scope: planScope,
      planId,
      expectedVersion: input.expectedVersion,
      name: nextName,
      version,
    })
    if (!updated) throw new RemakePlanError('REMAKE_PLAN_VERSION_CONFLICT', '复刻计划已更新，请刷新后再试')
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, updated, version)) } }
  }

  async reviewShot(scope: RemakePlanHttpScope, planId: string, shotIndexRaw: string, body: unknown) {
    if (!/^\d{1,2}$/u.test(shotIndexRaw)) throw new RemakePlanError('REMAKE_SHOT_NOT_FOUND', '镜头序号无效')
    const shotIndex = Number(shotIndexRaw)
    const input = parseReviewShotBody(body)
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    const expectedVersion = input.expectedVersion ?? plan.latestVersion
    if (plan.latestVersion !== expectedVersion) {
      throw new RemakePlanError('REMAKE_PLAN_VERSION_CONFLICT', '复刻计划已更新，请刷新后再复核')
    }
    const current = await store.findVersion(planScope, planId, plan.latestVersion)
    if (!current) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划版本不存在')
    if (shotIndex < 0 || shotIndex >= current.snapshot.shots.length) {
      throw new RemakePlanError('REMAKE_SHOT_NOT_FOUND', '指定镜头不存在')
    }
    const now = new Date().toISOString()
    const nextVersionNumber = current.version + 1
    const nextShots = current.snapshot.shots.map((shot) =>
      shot.index === shotIndex ? applyShotReview(shot, input, nextVersionNumber, scope.userId, now) : shot,
    )
    const nextSnapshot: RemakePlanSnapshot = { ...current.snapshot, shots: nextShots }
    const version: RemakePlanVersionRecord = {
      id: `rmv_${randomUUID()}`,
      scope: planScope,
      planId,
      version: nextVersionNumber,
      name: current.name,
      snapshot: nextSnapshot,
      snapshotDigest: snapshotDigestOf(nextSnapshot),
      createdByUserId: scope.userId,
      createdAt: now,
    }
    const updated = await store.appendVersion({
      scope: planScope,
      planId,
      expectedVersion,
      name: current.name,
      version,
    })
    if (!updated) throw new RemakePlanError('REMAKE_PLAN_VERSION_CONFLICT', '复刻计划已更新，请刷新后再复核')
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, updated, version)) } }
  }

  async reanalyze(scope: RemakePlanHttpScope, planId: string, body: unknown) {
    const input = parseAnalyzePlanBody(body)
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    const current = await store.findVersion(planScope, planId, plan.latestVersion)
    if (!current) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划版本不存在')
    const reference = await this.loadLockedReference(scope, plan.referenceId)
    const prepare = async (work?: AnalysisWork) => {
      const analyzed = await this.analyzer.analyzeReference({
        scope,
        work,
        reference,
        currentShots: current.snapshot.shots,
        requireDepth: input.requireDepth,
        ...optionalAnalysisArgs(input),
      })
      const version = buildReanalysisVersion(current, analyzed, scope.userId)
      if (work) {
        await work.finish(version, {
          ...plan,
          analysis: analyzed.analysis,
          analysisStatus: analyzed.analysisStatus,
          analysisGeneration: plan.analysisGeneration + 1,
          analysisError: speechFailure(analyzed.analysisStatus),
          activeAnalysisId: analyzed.activeAnalysisId,
        })
        return this.detail(scope, planId)
      }
      const updated = await store.appendVersion({
        scope: planScope,
        planId,
        expectedVersion: current.version,
        name: current.name,
        version,
        analysis: analyzed.analysis,
        analysisStatus: analyzed.analysisStatus,
        activeAnalysisId: analyzed.activeAnalysisId,
        analysisError: null,
        bumpGeneration: true,
      })
      if (!updated)
        throw new RemakePlanError('REMAKE_PLAN_VERSION_CONFLICT', '复刻计划已更新，请刷新后再分析')
      return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, updated, version)) } }
    }
    if (!plan.acceptance && !input.ocrProfileKey && !input.speechProfileKey) return prepare()
    const hash = digestOf({ input, source: reference.sourceVersionId, version: current.version })
    const work = await AnalysisWork.acquire(store, plan, scope, hash)
    return work.run(() => prepare(work))
  }

  private async applyReconciledSpeech(
    plan: RemakePlanRecord,
    speech: Awaited<ReturnType<RemakePlanPlatformService['getSpeechAnalysis']>>,
  ) {
    const voiceAudit = speech.status === 'succeeded' ? auditSpeechAnalysis(speech) : null
    const analysisStatus = reconciledStatusOf(speech.status, voiceAudit?.reviewRequired === true)
    const nextAnalysis =
      plan.analysis === null
        ? null
        : {
            ...plan.analysis,
            sound: { ...plan.analysis.sound, speech, voiceAudit },
            notes: [...plan.analysis.notes, ...(voiceAudit?.notes ?? [])],
          }
    const analysisError = speechFailure(speech.status)
    return { analysisStatus, analysis: nextAnalysis, analysisError }
  }

  async reconcileAnalysis(scope: RemakePlanHttpScope, planId: string) {
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    if (plan.activeAnalysisId === null || plan.analysisStatus !== 'analyzing') {
      return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, plan)) } }
    }
    const speech = await this.platform.getSpeechAnalysis(scope, plan.activeAnalysisId)
    if (speech.status === 'normalizing' || speech.status === 'analyzing') {
      return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, plan)) } }
    }
    const patch = await this.applyReconciledSpeech(plan, speech)
    const saved = await store.updateAnalysisGuarded(planScope, planId, plan.analysisGeneration, patch, [
      'analyzing',
    ])
    const finalPlan = saved ?? (await store.findPlan(planScope, planId)) ?? plan
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, finalPlan)) } }
  }

  async cancelAnalysis(scope: RemakePlanHttpScope, planId: string) {
    const store = await this.database.store()
    const planScope = this.scopeOnly(scope)
    const plan = await store.findPlan(planScope, planId)
    if (!plan) throw new RemakePlanError('REMAKE_PLAN_NOT_FOUND', '复刻计划不存在或无权访问')
    // While dispatch is unresolved, activeAnalysisId belongs to the previous version.
    // Cancelling it or discarding the receipt would allow a second paid submission.
    if (plan.acceptance) busy()
    if (plan.activeAnalysisId !== null && plan.analysisStatus === 'analyzing') {
      await this.platform.cancelSpeechAnalysis(scope, plan.activeAnalysisId).catch((error: unknown) => {
        logBudgetReconcileFailure('budget.remake_cancel_analysis_failed', error)
      })
    }
    const updated = await store.updateAnalysisGuarded(
      planScope,
      planId,
      plan.analysisGeneration,
      {
        bumpGeneration: true,
        analysisStatus: 'cancelled',
        activeAnalysisId: null,
        analysisError: { code: 'ANALYSIS_CANCELLED', message: '人声区间分析已取消' },
      },
      [plan.analysisStatus],
    )
    const finalPlan = updated ?? (await store.findPlan(planScope, planId)) ?? plan
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(scope, finalPlan)) } }
  }
}
