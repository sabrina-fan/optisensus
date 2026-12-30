import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { EditorPauseTrimPlatformService, pauseOrder } from './editor-pause-platform.service.js'
import { EditorError } from './editor/errors.js'
import { cutPointsFromEvidence } from './editor/pause-cuts.js'
import { parsePauseAnalysisBody } from './editor/policy.js'
import {
  EDITOR_PAUSE_ANALYSIS_ID,
  EDITOR_PAUSE_MIN_DURATION_MS,
  EDITOR_PAUSE_NOISE_DB,
  type EditorPauseTrimAnalysisRecord,
  type EditorPauseTrimAnalysisView,
} from './editor/pause-types.js'
import { editorFailureByCode, editorScopeOf, type EditorRoute } from './editor-http-support.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

type ServiceScope = AuthorizedWorkbenchScope & { workbench: 'cy'; projectId: string }

function redoOfBody(body: unknown) {
  if (parsePauseAnalysisBody(body).ok) return undefined
  if (
    body &&
    typeof body === 'object' &&
    'redoOf' in body &&
    Object.keys(body).length === 1 &&
    typeof body.redoOf === 'string'
  )
    return analysisIdParam(body.redoOf)
  throw new EditorError('EDITOR_INVALID_INPUT', '请求参数不合法')
}

function analysisIdParam(value: string): string {
  if (!EDITOR_PAUSE_ANALYSIS_ID.test(value)) {
    throw new EditorError('EDITOR_PAUSE_TRIM_INVALID', '停顿分析编号不合法')
  }
  return value
}

function analysisViewOf(record: EditorPauseTrimAnalysisRecord): EditorPauseTrimAnalysisView {
  return {
    analysisId: record.id,
    sourceAssetId: record.sourceAssetId,
    sourceVersionId: record.sourceVersionId,
    sourceDurationMs: record.sourceDurationMs,
    speechAnalysisId: record.speechAnalysisId,
    options: record.options,
    evidence: record.evidence,
    cutPoints: record.cutPoints,
    createdAt: record.createdAt,
  }
}

@Injectable()
export class EditorPauseTrimService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(EditorDatabaseService) private readonly database: EditorDatabaseService,
    @Inject(EditorPauseTrimPlatformService) private readonly platform: EditorPauseTrimPlatformService,
  ) {}

  async createAnalysis(route: EditorRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_project_pause_trim_analysis', true, async (scope) => {
      const redoOf = redoOfBody(body)
      const editorScope = editorScopeOf(scope)
      const store = await this.database.store()
      const current = await store.findCurrent(editorScope)
      if (!current) throw new EditorError('EDITOR_NOT_INITIALIZED', '工程时间线尚未初始化。')
      const { asset, fps, frameCount } = current.snapshot.source
      if (redoOf) {
        const previous = await store.findPauseTrimAnalysis(editorScope, redoOf)
        if (
          previous?.createdByUserId !== scope.userId ||
          previous.sourceAssetId !== asset.assetId ||
          previous.sourceVersionId !== asset.versionId
        ) {
          throw new EditorError('EDITOR_PAUSE_TRIM_NOT_FOUND', '找不到可重做的原片分析。')
        }
      }
      const actor = { ...editorScope, userId: scope.userId }
      const order = pauseOrder(actor, asset, redoOf)
      const { id } = order
      const existing = await store.findPauseTrimAnalysis(editorScope, id)
      if (existing) return { status: 201, body: { status: 'ok', analysis: analysisViewOf(existing) } }
      const analyzed = await this.platform.analyzeSource(actor, order, asset, route.signal)
      if (analyzed.evidence.engine === 'ffmpeg') await this.reauthorize(route, scope)
      const cutPoints = cutPointsFromEvidence(analyzed.evidence, { fps, frameCount })
      const record: EditorPauseTrimAnalysisRecord = {
        id,
        scope: editorScope,
        sourceAssetId: asset.assetId,
        sourceVersionId: asset.versionId,
        sourceDurationMs: Math.round((frameCount / fps) * 1000),
        speechAnalysisId: analyzed.speechAnalysisId,
        options: { noiseDb: EDITOR_PAUSE_NOISE_DB, minDurationMs: EDITOR_PAUSE_MIN_DURATION_MS },
        evidence: analyzed.evidence,
        cutPoints,
        createdByUserId: scope.userId,
        createdAt: new Date().toISOString(),
      }
      const stored = await store.createPauseTrimAnalysis(record).catch(async (error: unknown) => {
        const concurrent = await store.findPauseTrimAnalysis(editorScope, id)
        if (concurrent?.speechAnalysisId !== record.speechAnalysisId) throw error
        return concurrent
      })
      this.audit(scope, 'create_project_pause_trim_analysis', {
        analysisId: stored.id,
        sourceRevision: current.revision,
        cutPointCount: stored.cutPoints.length,
      })
      return {
        status: 201,
        body: { status: 'ok', analysis: analysisViewOf(stored) },
      }
    })
  }

  private async reauthorize(route: EditorRoute, scope: ServiceScope) {
    const current = await this.workbench.authorizeProjectScope(
      { ...route, action: 'create_project_pause_trim_analysis' },
      true,
    )
    if (current.userId !== scope.userId || current.ownerNamespace !== scope.ownerNamespace)
      throw new EditorError('EDITOR_ASSET_UNAVAILABLE', '原片访问权限已变更。')
  }

  async getAnalysis(route: EditorRoute, rawAnalysisId: string): Promise<AccessResult> {
    return this.withScope(route, 'read_project_editor', false, async (scope) => {
      const analysisId = analysisIdParam(rawAnalysisId)
      const store = await this.database.store()
      const record = await store.findPauseTrimAnalysis(editorScopeOf(scope), analysisId)
      if (!record) {
        throw new EditorError('EDITOR_PAUSE_TRIM_NOT_FOUND', '停顿分析结果不存在或已失效，请重新分析。')
      }
      return { status: 200, body: { status: 'ok', analysis: analysisViewOf(record) } }
    })
  }

  private async withScope<T extends AccessResult>(
    route: EditorRoute,
    action: string,
    writable: boolean,
    operation: (scope: ServiceScope) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action,
      },
      writable,
    )
    if (authorized.workbench !== 'cy') {
      this.guard.deny(
        action,
        'editor_workbench_forbidden',
        { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
        { code: 'EDITOR_WORKBENCH_FORBIDDEN', message: '工程剪辑仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: ServiceScope = {
      ...authorized,
      workbench: 'cy',
      projectId: authorized.project.id,
    }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof EditorError)) throw error
      const failure = editorFailureByCode[error.code]
      return this.guard.deny(
        action,
        failure.reason,
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          projectId: scope.projectId,
          code: error.code,
        },
        { code: error.code, status: failure.status, message: error.message || failure.message },
      )
    }
  }

  private audit(scope: ServiceScope, action: string, fields: Readonly<Record<string, unknown>>): void {
    this.guard.log('editor.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      projectId: scope.projectId,
      ...fields,
    })
  }
}
