import assert from 'node:assert/strict'
import { spansOf, SECRET_MARKERS, type JsonRecord } from './agent-evaluation-langfuse.mts'
import {
  EVALUATION_PUBLIC_KEY,
  EVALUATION_SECRET_KEY,
  createEvaluationBatch,
  evaluationBatchBody,
  expectNoSecrets,
  expectSanitizedText,
  exportEvaluationBatch,
  recordOfBatch,
  runEvaluationBatch,
  submitCount,
  toolCase,
} from './agent-evaluation-http.mts'
import {
  detailOf,
  recordOf,
  recordOfExport,
  waitRecord,
  type ExportCheckContext,
} from './agent-evaluation-export-checks.mts'
import type { ModelScenario } from './mp-005-harness.mts'

type OfflineRun = {
  batchId: string
  recordId: string
  record: JsonRecord
  submitsBefore: number
}

async function runOfflineBatch(ctx: ExportCheckContext, sc: ModelScenario): Promise<OfflineRun> {
  ctx.langfuse.reset()
  ctx.langfuse.setAvailable(false)
  const submitsBefore = submitCount(ctx.harness)
  const batch = await createEvaluationBatch(
    ctx.harness,
    sc,
    evaluationBatchBody({
      profileKey: 'canvas-chat',
      allowedTools: [],
      cases: [
        toolCase({
          caseKey: 'case-offline',
          contentApproved: true,
          messages: [{ role: 'user', content: `离线评测 Authorization: Bearer ${SECRET_MARKERS.bearer}` }],
        }),
      ],
    }),
  )
  const batchId = String(batch.id)
  const run = await runEvaluationBatch(ctx.harness, sc, batchId)
  assert.equal(run.status, 200, run.text)
  const record = (recordOfBatch(run).records as JsonRecord[])[0]!
  const recordId = String(record.recordId)
  assert.equal(record.recordStatus, 'completed')
  assert.deepEqual(record.usage, { inputTokens: 4, outputTokens: 2, totalTokens: 6, providerFeeMicros: 0 })
  assert.equal(submitCount(ctx.harness), submitsBefore + 1)
  return { batchId, recordId, record, submitsBefore }
}

async function verifyOfflinePending(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  run: OfflineRun,
): Promise<void> {
  const pending = await waitRecord(
    ctx,
    sc,
    run.batchId,
    run.recordId,
    (item) => item.exportAttempts === 1 && item.exportStatus === 'pending',
  )
  assert.match(String(pending.lastExportError), /^LANGFUSE_HTTP_503/u)
  assert.equal(submitCount(ctx.harness), run.submitsBefore + 1)
  assert.ok(ctx.langfuse.requests.length >= 1)
  expectNoSecrets(ctx.langfuse.requests.map((item) => item.body))
  assert.ok(ctx.harness.output().includes('agent_evaluation.export_pending'))
  expectNoSecrets(ctx.harness.output(), [EVALUATION_SECRET_KEY, EVALUATION_PUBLIC_KEY])
}

async function verifyRestartResend(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  run: OfflineRun,
): Promise<void> {
  ctx.langfuse.setAvailable(true)
  await ctx.harness.restart()
  const afterRestart = await detailOf(ctx, sc, run.batchId)
  const persisted = afterRestart.records.find((item) => item.recordId === run.recordId)
  assert.equal(persisted?.exportStatus, 'pending')
  assert.equal(persisted?.exportAttempts, 1)
  const resend = await exportEvaluationBatch(ctx.harness, sc, run.batchId)
  const resendBody = recordOfExport(resend)
  assert.equal(resendBody.exported, 1)
  assert.equal(resendBody.pending, 0)
  const exported = await waitRecord(
    ctx,
    sc,
    run.batchId,
    run.recordId,
    (item) => item.exportStatus === 'exported',
  )
  assert.equal(exported.exportAttempts, 2)
  assert.equal(exported.lastExportError, null)
  assert.deepEqual(exported.usage, run.record.usage)
  assert.equal(submitCount(ctx.harness), run.submitsBefore + 1)
  assert.equal(ctx.langfuse.otelBodies.length, 1)
  const lfTraceId = String(spansOf(ctx.langfuse.otelBodies[0]!)[0]?.traceId)
  assert.equal(
    ctx.langfuse.scorePosts.filter(
      (score) => score.traceId === lfTraceId && score.name === 'generation_succeeded',
    ).length,
    1,
  )
  expectSanitizedText(JSON.stringify(ctx.langfuse.requests))
}

async function verifyOfflineRerun(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  run: OfflineRun,
): Promise<void> {
  const requestsBeforeRerun = ctx.langfuse.requests.length
  const rerun = await runEvaluationBatch(ctx.harness, sc, run.batchId)
  const rerunRecord = (recordOfBatch(rerun).records as JsonRecord[])[0]!
  assert.equal(rerunRecord.recordId, run.recordId)
  assert.equal(rerunRecord.exportStatus, 'exported')
  assert.equal(submitCount(ctx.harness), run.submitsBefore + 1)
  const noopExport = await exportEvaluationBatch(ctx.harness, sc, run.batchId)
  assert.equal(recordOfExport(noopExport).exported, 0)
  assert.equal(ctx.langfuse.requests.length, requestsBeforeRerun)
  assert.equal(submitCount(ctx.harness), run.submitsBefore + 1)
}

export async function verifyOfflineResend(ctx: ExportCheckContext, sc: ModelScenario): Promise<void> {
  const run = await runOfflineBatch(ctx, sc)
  await verifyOfflinePending(ctx, sc, run)
  await verifyRestartResend(ctx, sc, run)
  await verifyOfflineRerun(ctx, sc, run)
}

export async function verifyAuditAndMetrics(ctx: ExportCheckContext, sc: ModelScenario): Promise<void> {
  const base = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/ic/observability`
  const auditResponse = await ctx.harness.request(`${base}/audit?limit=500`, {
    cookie: sc.group.account.cookie,
  })
  assert.equal(auditResponse.status, 200, auditResponse.text)
  const auditBody = recordOf(auditResponse.body)
  const records = auditBody.records as JsonRecord[]
  const actions = new Set(records.map((record) => String(record.action)))
  for (const action of [
    'agent_evaluation.batch_created',
    'agent_evaluation.batch_run',
    'agent_evaluation.review_recorded',
    'agent_evaluation.exported',
    'agent_evaluation.export_pending',
  ]) {
    assert.ok(actions.has(action), `缺少审计动作 ${action}`)
  }
  expectSanitizedText(JSON.stringify(auditBody))
  expectNoSecrets(auditBody, [EVALUATION_SECRET_KEY, EVALUATION_PUBLIC_KEY])
  const metricsResponse = await ctx.harness.request(`${base}/metrics`, {
    cookie: sc.group.account.cookie,
  })
  assert.equal(metricsResponse.status, 200, metricsResponse.text)
  const metrics = recordOf(metricsResponse.body).agentEvaluation as JsonRecord
  assert.deepEqual(metrics, {
    batches: 2,
    cases: 2,
    records: 2,
    completed: 2,
    failed: 0,
    pendingExport: 0,
    exported: 2,
    reviewed: 1,
  })
}
