import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { AccessGuard } from '../access-guard.js'
import type { AccessResult } from '../access-policy.js'
import type { EvaluationMetrics } from '../agent-evaluation-store/index.js'
import type { EvaluationBatch, EvaluationCase, EvaluationRecord } from '../agent-evaluation-store/index.js'
import { IdentityService } from '../identity.service.js'
import { ModelGatewayClient } from '../model-gateway.client.js'
import { platformTraceId } from '../mp-005-contract.js'
import { currentTraceId } from '../observability-context.js'
import { ObservabilityRecorder } from '../observability-recorder.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import { AgentEvaluationDatabaseService } from './database.service.js'
import { resolveEvaluationExportConfig } from './config.js'
import { EvaluationError } from './errors.js'
import { exportEvaluationBatch, type ExportAuditEntry } from './exporter.js'
import { evaluationRecordId } from './ids.js'
import { parseEmptyEvaluationBody, parseEvaluationBatchBody, parseEvaluationReviewBody } from './policy.js'
import { executeEvaluationCase } from './runner.js'
import { publicEvaluationBatch, publicEvaluationCase, publicEvaluationRecord } from './views.js'

export type EvaluationRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

export type EvaluationScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly userId: string
}

type AuditSummary = Record<string, unknown>

type AuditEntry = {
  readonly action: string
  readonly outcome: string
  readonly resourceType: string
  readonly resourceId: string
  readonly resourceVersion?: number
  readonly resultSummary?: AuditSummary
}

@Injectable()
export class AgentEvaluationService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(AgentEvaluationDatabaseService) private readonly database: AgentEvaluationDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private scopeOf(authorized: AuthorizedWorkbenchScope): EvaluationScope {
    return {
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      workbench: 'ic',
      userId: authorized.userId,
    }
  }

  private async withScope(
    route: EvaluationRoute,
    action: string,
    writable: boolean,
    operation: (scope: EvaluationScope) => Promise<AccessResult>,
  ): Promise<AccessResult> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    if (authorized.workbench !== 'ic') {
      this.guard.deny(
        action,
        'evaluation_workbench_forbidden',
        { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
        { code: 'EVALUATION_WORKBENCH_FORBIDDEN', message: 'Agent 评测仅属于 IC 工作台', status: 403 },
      )
    }
    try {
      return await operation(this.scopeOf(authorized))
    } catch (error) {
      if (error instanceof EvaluationError) {
        return this.guard.deny(
          action,
          'evaluation_rule',
          {
            userId: authorized.userId,
            workspaceId: authorized.workspaceId,
            workbench: 'ic',
            code: error.code,
          },
          { code: error.code, message: error.message, status: error.status },
        )
      }
      throw error
    }
  }

  private async audit(scope: EvaluationScope, entry: AuditEntry): Promise<void> {
    await this.observability.record({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
      },
      category: 'audit',
      action: entry.action,
      outcome: entry.outcome,
      actorId: scope.userId,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      ...(entry.resourceVersion === undefined ? {} : { resourceVersion: entry.resourceVersion }),
      ...(entry.resultSummary === undefined ? {} : { resultSummary: entry.resultSummary }),
    })
  }

  private async exportAudit(entry: ExportAuditEntry): Promise<void> {
    await this.audit(entry.scope, {
      action: entry.action,
      outcome: entry.outcome,
      resourceType: 'agent_evaluation_record',
      resourceId: entry.recordId,
      resourceVersion: entry.exportAttempts,
      resultSummary: {
        batchId: entry.batchId,
        recordId: entry.recordId,
        exportStatus: entry.exportStatus,
        exportAttempts: entry.exportAttempts,
        ...(entry.errorCode === undefined ? {} : { errorCode: entry.errorCode }),
      },
    })
  }

  private async batchOrFail(scope: EvaluationScope, batchId: string): Promise<EvaluationBatch> {
    const store = await this.database.store()
    const batch = await store.getBatch(scope, batchId)
    if (batch === null)
      throw new EvaluationError('EVALUATION_BATCH_NOT_FOUND', '评测批次不存在或无权访问', 404)
    return batch
  }

  async createBatch(route: EvaluationRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'agent_evaluation.batch.create', true, async (scope) => {
      const input = parseEvaluationBatchBody(body)
      const store = await this.database.store()
      const batchId = `aeb_${randomUUID()}`
      const now = new Date()
      const created = await store.createBatch({
        batch: {
          id: batchId,
          ...scope,
          name: input.name,
          purpose: input.purpose,
          profileKey: input.profileKey,
          parameters: input.parameters,
          allowedTools: input.allowedTools,
          allowedNodeIds: input.allowedNodeIds,
          exportApproved: input.exportApproved,
          caseCount: input.cases.length,
        },
        cases: input.cases.map((item) => ({
          id: `aec_${randomUUID()}`,
          batchId,
          ...scope,
          caseKey: item.caseKey,
          messages: item.messages,
          criteria: item.criteria,
          document: item.document as unknown as Record<string, unknown> | null,
          contentApproved: item.contentApproved,
        })),
        now,
      })
      await this.audit(scope, {
        action: 'agent_evaluation.batch_created',
        outcome: 'ok',
        resourceType: 'agent_evaluation_batch',
        resourceId: created.batch.id,
        resultSummary: {
          batchId: created.batch.id,
          caseCount: created.batch.caseCount,
          exportApproved: created.batch.exportApproved,
        },
      })
      return { status: 201, body: { status: 'ok', batch: publicEvaluationBatch(created.batch) } }
    })
  }

  async listBatches(route: EvaluationRoute): Promise<AccessResult> {
    return this.withScope(route, 'agent_evaluation.batch.list', false, async (scope) => {
      const store = await this.database.store()
      const batches = await store.listBatches(scope)
      return { status: 200, body: { status: 'ok', batches: batches.map(publicEvaluationBatch) } }
    })
  }

  async getBatch(route: EvaluationRoute, batchId: string): Promise<AccessResult> {
    return this.withScope(route, 'agent_evaluation.batch.get', false, async (scope) => {
      const store = await this.database.store()
      const batch = await this.batchOrFail(scope, batchId)
      const cases = await store.listCases(scope, batch.id)
      const records = await store.listRecords(scope, batch.id)
      return {
        status: 200,
        body: {
          status: 'ok',
          batch: publicEvaluationBatch(batch),
          cases: cases.map(publicEvaluationCase),
          records: records.map(publicEvaluationRecord),
        },
      }
    })
  }

  private async autoExport(
    scope: EvaluationScope,
    batch: EvaluationBatch,
    records: readonly EvaluationRecord[],
  ): Promise<void> {
    const config = resolveEvaluationExportConfig(process.env)
    if (!config.enabled) return
    const store = await this.database.store()
    await exportEvaluationBatch({
      scope,
      batch,
      records,
      config,
      store,
      audit: (entry) => this.exportAudit(entry),
    })
  }

  private async executeMissingCases(
    scope: EvaluationScope,
    batch: EvaluationBatch,
    cases: EvaluationCase[],
    existing: Map<string, EvaluationRecord>,
  ): Promise<{ records: EvaluationRecord[]; newRecords: EvaluationRecord[] }> {
    const store = await this.database.store()
    const gateway = new ModelGatewayClient(
      resolveApiConfig(process.env).platform,
      this.identity.serviceJwtConfig(),
    )
    const traceId = platformTraceId(currentTraceId())
    const records: EvaluationRecord[] = []
    const newRecords: EvaluationRecord[] = []
    for (const item of cases) {
      const found = existing.get(item.caseKey)
      if (found !== undefined) {
        records.push(found)
        continue
      }
      const recordId = evaluationRecordId(batch.id, item.caseKey)
      const draft = await executeEvaluationCase({
        scope,
        batch,
        caseItem: item,
        recordId,
        traceId,
        gateway,
      })
      const created = await store.createRecord(draft)
      records.push(created)
      newRecords.push(created)
    }
    return { records, newRecords }
  }

  async runBatch(route: EvaluationRoute, batchId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'agent_evaluation.batch.run', true, async (scope) => {
      parseEmptyEvaluationBody(body)
      const store = await this.database.store()
      const batch = await this.batchOrFail(scope, batchId)
      const cases = await store.listCases(scope, batch.id)
      const existingRecords = await store.listRecords(scope, batch.id)
      const existing = new Map(existingRecords.map((record) => [record.caseKey, record]))
      const executed = await this.executeMissingCases(scope, batch, cases, existing)
      const completedCount = executed.newRecords.filter(
        (record) => record.recordStatus === 'completed',
      ).length
      const failedCount = executed.newRecords.length - completedCount
      await this.audit(scope, {
        action: 'agent_evaluation.batch_run',
        outcome: 'ok',
        resourceType: 'agent_evaluation_batch',
        resourceId: batch.id,
        resultSummary: {
          batchId: batch.id,
          recordCount: executed.newRecords.length,
          completedCount,
          failedCount,
          exportApproved: batch.exportApproved,
        },
      })
      if (executed.newRecords.length > 0 && batch.exportApproved) {
        const allRecords = await store.listRecords(scope, batch.id)
        void this.autoExport(scope, batch, allRecords).catch(() => undefined)
      }
      return {
        status: 200,
        body: {
          status: 'ok',
          batchId: batch.id,
          records: executed.records.map(publicEvaluationRecord),
          summary: {
            recordCount: executed.newRecords.length,
            completedCount,
            failedCount,
          },
        },
      }
    })
  }

  async reviewRecord(
    route: EvaluationRoute,
    batchId: string,
    recordId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'agent_evaluation.record.review', true, async (scope) => {
      const input = parseEvaluationReviewBody(body)
      const store = await this.database.store()
      await this.batchOrFail(scope, batchId)
      const record = await store.updateReview({
        scope,
        batchId,
        recordId,
        verdict: input.verdict,
        score: input.score,
        comment: input.comment,
        reviewedAt: new Date(),
      })
      if (record === null) {
        throw new EvaluationError('EVALUATION_RECORD_NOT_FOUND', '评测记录不存在或无权访问', 404)
      }
      await this.audit(scope, {
        action: 'agent_evaluation.review_recorded',
        outcome: 'ok',
        resourceType: 'agent_evaluation_record',
        resourceId: record.id,
        resourceVersion: record.reviewRevision,
        resultSummary: {
          batchId,
          recordId: record.id,
          verdict: input.verdict,
          score: input.score,
          reviewRevision: record.reviewRevision,
        },
      })
      return { status: 200, body: { status: 'ok', record: publicEvaluationRecord(record) } }
    })
  }

  async exportBatch(route: EvaluationRoute, batchId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'agent_evaluation.batch.export', true, async (scope) => {
      parseEmptyEvaluationBody(body)
      const store = await this.database.store()
      const batch = await this.batchOrFail(scope, batchId)
      const records = await store.listRecords(scope, batch.id)
      const config = resolveEvaluationExportConfig(process.env)
      const summary = await exportEvaluationBatch({
        scope,
        batch,
        records,
        config,
        store,
        audit: (entry) => this.exportAudit(entry),
      })
      return { status: 200, body: { status: 'ok', export: summary } }
    })
  }

  async metrics(scope: {
    workspaceId: string
    ownerNamespace: string
    workbench: string
  }): Promise<EvaluationMetrics> {
    return this.database.metrics(scope)
  }
}
