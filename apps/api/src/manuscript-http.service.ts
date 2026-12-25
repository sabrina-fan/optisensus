import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { ManuscriptDatabaseService } from './manuscript-database.service.js'
import { resolveInsertionAssets } from './manuscript-assets.js'
import { ManuscriptError } from './manuscript/errors.js'
import {
  parseAnalyzeManuscriptBody,
  parseInitManuscriptBody,
  parseSaveManuscriptBody,
} from './manuscript/policy.js'
import { analyzeManuscript, buildSnapshot } from './manuscript/snapshot.js'
import { validateSource, validateTimeline } from './manuscript/source.js'
import type {
  InitManuscriptInput,
  ManuscriptRevisionRecord,
  ManuscriptScope,
  ManuscriptSnapshot,
} from './manuscript/types.js'
import { detailOf, stateOf, summaryOf } from './manuscript/views.js'
import {
  manuscriptFailureOf,
  manuscriptScopeOf,
  staleManuscriptRevisionError,
  type ManuscriptHttpScope,
  type ManuscriptRoute,
} from './manuscript-http-support.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

type ServiceScope = AuthorizedWorkbenchScope & { workbench: 'cy'; projectId: string }

type RevisionRecordInput = {
  scope: ManuscriptScope
  revision: number
  kind: 'initial' | 'revision'
  snapshot: ManuscriptSnapshot
  userId: string
  createdAt: string
}

function inputOf<T>(parsed: T | undefined): T {
  if (parsed !== undefined) return parsed
  throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '请求参数不合法')
}

function revisionParam(value: string): number {
  if (!/^\d{1,9}$/u.test(value)) {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '修订编号不合法')
  }
  const revision = Number(value)
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '修订编号不合法')
  }
  return revision
}

function revisionRecordOf(input: RevisionRecordInput): ManuscriptRevisionRecord {
  const { scope, revision, kind, snapshot, userId, createdAt } = input
  const summary = summaryOf(snapshot, {
    revision,
    kind,
    createdAt,
    createdByUserId: userId,
  })
  return {
    id: `msr_${randomUUID()}`,
    scope,
    revision,
    snapshot,
    summary,
    createdByUserId: userId,
    createdAt,
  }
}

@Injectable()
export class ManuscriptService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ManuscriptDatabaseService) private readonly database: ManuscriptDatabaseService,
    @Inject(AssetDatabaseService) private readonly assetDatabase: AssetDatabaseService,
  ) {}

  async getManuscript(route: ManuscriptRoute): Promise<AccessResult> {
    return this.withScope(route, 'read_project_manuscript', false, async (scope) => {
      const store = await this.database.store()
      const records = await store.listRevisions(manuscriptScopeOf(scope))
      return { status: 200, body: { status: 'ok', manuscript: stateOf(records) } }
    })
  }

  async getRevision(route: ManuscriptRoute, rawRevision: string): Promise<AccessResult> {
    return this.withScope(route, 'read_project_manuscript', false, async (scope) => {
      const revision = revisionParam(rawRevision)
      const store = await this.database.store()
      const record = await store.findRevision(manuscriptScopeOf(scope), revision)
      if (!record) {
        throw new ManuscriptError('MANUSCRIPT_REVISION_NOT_FOUND', '原稿修订不存在或无权访问')
      }
      return { status: 200, body: { status: 'ok', detail: detailOf(record) } }
    })
  }

  async analyze(route: ManuscriptRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'analyze_project_manuscript', false, async () => {
      const input = inputOf(parseAnalyzeManuscriptBody(body))
      const analysis = analyzeManuscript(input)
      return { status: 200, body: { status: 'ok', analysis } }
    })
  }

  async initManuscript(route: ManuscriptRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'initialize_project_manuscript', true, async (scope) => {
      const input = inputOf(parseInitManuscriptBody(body))
      const store = await this.database.store()
      const scopeKey = manuscriptScopeOf(scope)
      const existing = await store.findCurrent(scopeKey)
      if (existing) {
        throw new ManuscriptError('MANUSCRIPT_ALREADY_INITIALIZED', '原稿校对已初始化。')
      }
      const snapshot = await this.snapshotOf(scope, input)
      const now = new Date().toISOString()
      const record = revisionRecordOf({
        scope: scopeKey,
        revision: 0,
        kind: 'initial',
        snapshot,
        userId: scope.userId,
        createdAt: now,
      })
      const created = await store.createInitial(scopeKey, record)
      if (created.kind === 'exists') {
        throw new ManuscriptError('MANUSCRIPT_ALREADY_INITIALIZED', '原稿校对已初始化。')
      }
      const records = await store.listRevisions(scopeKey)
      this.audit(scope, 'initialize_project_manuscript', { revision: 0 })
      return { status: 201, body: { status: 'ok', manuscript: stateOf(records) } }
    })
  }

  async saveRevision(route: ManuscriptRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'save_project_manuscript_revision', true, async (scope) => {
      const input = inputOf(parseSaveManuscriptBody(body))
      const store = await this.database.store()
      const scopeKey = manuscriptScopeOf(scope)
      const current = await store.findCurrent(scopeKey)
      if (!current) {
        throw new ManuscriptError('MANUSCRIPT_NOT_INITIALIZED', '原稿校对尚未初始化。')
      }
      if (current.revision !== input.expectedRevision) throw staleManuscriptRevisionError()
      const snapshot = await this.snapshotOf(scope, input)
      const nextRevision = current.revision + 1
      const now = new Date().toISOString()
      const record = revisionRecordOf({
        scope: scopeKey,
        revision: nextRevision,
        kind: 'revision',
        snapshot,
        userId: scope.userId,
        createdAt: now,
      })
      const result = await store.appendRevision({
        scope: scopeKey,
        expectedRevision: input.expectedRevision,
        record,
      })
      if (result.kind === 'stale') throw staleManuscriptRevisionError()
      if (result.kind === 'not_initialized') {
        throw new ManuscriptError('MANUSCRIPT_NOT_INITIALIZED', '原稿校对尚未初始化。')
      }
      if (result.kind === 'conflict') {
        throw new ManuscriptError('MANUSCRIPT_REVISION_CONFLICT', '原稿修订已变化，请刷新后重试。')
      }
      const records = await store.listRevisions(scopeKey)
      this.audit(scope, 'save_project_manuscript_revision', {
        revision: nextRevision,
        expectedRevision: input.expectedRevision,
        insertionCount: snapshot.insertions.length,
      })
      return { status: 201, body: { status: 'ok', manuscript: stateOf(records) } }
    })
  }

  private async snapshotOf(
    scope: ManuscriptHttpScope,
    input: InitManuscriptInput,
  ): Promise<ManuscriptSnapshot> {
    const source = validateSource(input.manuscript)
    const timeline = validateTimeline(input.timeline)
    const assets = await this.assetDatabase.store()
    const refs = await resolveInsertionAssets(assets, scope, input.insertions)
    const { snapshot } = buildSnapshot({
      source,
      timeline,
      cueInputs: input.recognizedCues,
      finalCues: input.finalCues,
      insertionInputs: input.insertions,
      assets: refs,
    })
    return snapshot
  }

  private async withScope<T extends AccessResult>(
    route: ManuscriptRoute,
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
        'manuscript_workbench_forbidden',
        { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
        { code: 'MANUSCRIPT_WORKBENCH_FORBIDDEN', message: '原稿校对仅属于 CY 工作台', status: 403 },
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
      if (!(error instanceof ManuscriptError)) throw error
      const failure = manuscriptFailureOf(error.code)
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
    this.guard.log('manuscript.audit', {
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
