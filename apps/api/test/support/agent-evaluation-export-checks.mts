import assert from 'node:assert/strict'
import { spansOf, SECRET_MARKERS, type FakeLangfuse, type JsonRecord } from './agent-evaluation-langfuse.mts'
import {
  EVALUATION_PUBLIC_KEY,
  EVALUATION_SECRET_KEY,
  createEvaluationBatch,
  expectNoSecrets,
  expectSanitizedText,
  exportEvaluationBatch,
  getEvaluationBatch,
  recordOfBatch,
  reviewEvaluationRecord,
  runEvaluationBatch,
  submitCount,
  waitFor,
} from './agent-evaluation-http.mts'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'

export type ExportCheckContext = {
  harness: ModelHarness
  langfuse: FakeLangfuse
}

export function recordOf(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : {}
}

export function recordOfExport(response: { body: unknown }): JsonRecord {
  return recordOf(recordOf(response.body).export)
}

export async function detailOf(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  batchId: string,
): Promise<{ batch: JsonRecord; records: JsonRecord[] }> {
  const response = await getEvaluationBatch(ctx.harness, sc, batchId)
  assert.equal(response.status, 200, response.text)
  const body = recordOf(response.body)
  return { batch: body.batch as JsonRecord, records: body.records as JsonRecord[] }
}

export async function waitRecord(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  batchId: string,
  recordId: string,
  ready: (record: JsonRecord) => boolean,
): Promise<JsonRecord> {
  return waitFor(
    async () => {
      const { records } = await detailOf(ctx, sc, batchId)
      const found = records.find((item) => item.recordId === recordId)
      assert.ok(found, '评测记录应已持久化')
      return found
    },
    ready,
    15000,
  )
}

function attributeOf(span: JsonRecord, key: string): string | undefined {
  const attributes = Array.isArray(span.attributes) ? span.attributes : []
  for (const entry of attributes) {
    const item = entry as { key?: string; value?: { stringValue?: string } }
    if (item.key === key) return item.value?.stringValue
  }
  return undefined
}

function assertSafeResponse(response: { body: unknown; text: string }): void {
  expectNoSecrets(response.body)
  expectNoSecrets(response.text, [EVALUATION_SECRET_KEY, EVALUATION_PUBLIC_KEY])
}

type SanitizedRun = {
  batchId: string
  recordId: string
  record: JsonRecord
  versions: JsonRecord
  run: { body: unknown; text: string }
}

async function runSanitizedBatch(ctx: ExportCheckContext, sc: ModelScenario): Promise<SanitizedRun> {
  ctx.langfuse.reset()
  const submitsBefore = submitCount(ctx.harness)
  const batch = await createEvaluationBatch(ctx.harness, sc)
  const batchId = String(batch.id)
  const run = await runEvaluationBatch(ctx.harness, sc, batchId)
  const record = (recordOfBatch(run).records as JsonRecord[])[0]!
  const recordId = String(record.recordId)
  assert.match(recordId, /^evr_[0-9a-f]{32}$/u)
  assert.equal(record.recordStatus, 'completed')
  assert.equal(record.reply, '已完成画布工具调用')
  assert.equal(submitCount(ctx.harness), submitsBefore + 1)

  const evidence = record.toolEvidence as JsonRecord[]
  assert.equal(evidence.length, 1)
  const toolEvidence = evidence[0]
  assert.ok(toolEvidence)
  assert.equal(toolEvidence.name, 'create_text_node')
  assert.equal(toolEvidence.kind, 'write')
  // 模型只提议文本内容，显式布局坐标属于 MCP 客户端，不能混入模型证据。
  assert.deepEqual(toolEvidence.arguments, { title: '合成画布笔记', content: '助手合成的正文' })
  assert.equal(Object.hasOwn(toolEvidence.arguments as JsonRecord, 'position'), false)
  assert.ok((toolEvidence.result as JsonRecord).nodeId)

  const versions = record.versions as JsonRecord
  assert.equal(versions.purpose, 'text.generate')
  assert.equal(versions.profileKey, 'canvas-create')
  assert.equal(versions.configVersion, 1)
  assert.equal(versions.provider, 'http')
  assert.equal(versions.modelId, 'vendor-l-canvas-create-v1')
  assert.deepEqual(record.usage, { inputTokens: 17, outputTokens: 6, totalTokens: 23, providerFeeMicros: 31 })
  expectSanitizedText(JSON.stringify(record))
  return { batchId, recordId, record, versions, run }
}

async function verifyExportPersisted(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  batchId: string,
  recordId: string,
  run: SanitizedRun['run'],
): Promise<void> {
  const exported = await waitRecord(ctx, sc, batchId, recordId, (item) => item.exportStatus === 'exported')
  assert.equal(exported.exportAttempts, 1)
  assert.equal(exported.lastExportError, null)
  assert.ok(exported.exportedAt)
  assertSafeResponse({ body: run, text: run.text })

  const modelRequest = ctx.harness.simulator.requests
    .filter((item) => item.path === '/v1/models/invocations')
    .at(-1)
  assert.ok(modelRequest)
  expectNoSecrets(modelRequest.body)
  assert.ok(JSON.stringify(modelRequest.body).includes('[REDACTED]'))

  const expectedAuth = `Basic ${Buffer.from(`${EVALUATION_PUBLIC_KEY}:${EVALUATION_SECRET_KEY}`).toString('base64')}`
  for (const captured of ctx.langfuse.requests) assert.equal(captured.authorization, expectedAuth)
  assert.deepEqual(ctx.langfuse.unexpected, [])
  const paths = ctx.langfuse.requests.map((item) => `${item.method} ${item.path}`)
  assert.ok(paths.includes('POST /api/public/v2/datasets'))
  assert.ok(paths.some((path) => path.startsWith('GET /api/public/dataset-items/')))
  assert.ok(paths.includes('POST /api/public/dataset-items'))
  assert.ok(paths.includes('GET /api/public/v2/observations'))
  assert.ok(paths.includes('POST /api/public/otel/v1/traces'))
  assert.ok(paths.includes('POST /api/public/scores'))
}

function verifyDatasetItem(
  ctx: ExportCheckContext,
  batchId: string,
  recordId: string,
  versions: JsonRecord,
): void {
  const datasetItem = ctx.langfuse.requests.find(
    (item) => item.path === '/api/public/dataset-items' && item.method === 'POST',
  )
  assert.ok(datasetItem)
  expectSanitizedText(JSON.stringify(datasetItem.body))
  assert.deepEqual((datasetItem.body as JsonRecord).metadata, {
    batchId,
    caseKey: 'case-tool',
    recordId,
    versions,
  })
}

function verifyTraceSpans(
  ctx: ExportCheckContext,
  batchId: string,
  recordId: string,
  versions: JsonRecord,
  record: JsonRecord,
): JsonRecord {
  assert.equal(ctx.langfuse.otelBodies.length, 1)
  const spans = spansOf(ctx.langfuse.otelBodies[0]!)
  const root = spans.find((span) => attributeOf(span, 'langfuse.observation.type') === 'AGENT')
  const generation = spans.find((span) => attributeOf(span, 'langfuse.observation.type') === 'GENERATION')
  const tool = spans.find((span) => attributeOf(span, 'langfuse.observation.type') === 'TOOL')
  assert.ok(root && generation && tool)
  assert.match(String(root.traceId), /^[0-9a-f]{32}$/u)
  assert.match(String(root.spanId), /^[0-9a-f]{16}$/u)
  assert.equal(generation.parentSpanId, root.spanId)
  assert.equal(tool.parentSpanId, root.spanId)
  assert.equal(attributeOf(root, 'langfuse.session.id'), batchId)
  assert.equal(attributeOf(root, 'langfuse.observation.metadata.recordId'), recordId)
  assert.deepEqual(JSON.parse(attributeOf(root, 'langfuse.observation.metadata.versions') ?? '{}'), versions)
  assert.deepEqual(JSON.parse(attributeOf(root, 'langfuse.observation.metadata.usage') ?? '{}'), record.usage)
  expectSanitizedText(attributeOf(root, 'langfuse.observation.input') ?? '')
  assert.equal(attributeOf(generation, 'langfuse.observation.model.name'), 'vendor-l-canvas-create-v1')
  assert.equal(attributeOf(generation, 'langfuse.observation.model.provider'), 'http')
  assert.deepEqual(JSON.parse(attributeOf(generation, 'langfuse.observation.usage_details') ?? '{}'), {
    input: 17,
    output: 6,
    total: 23,
  })
  expectSanitizedText(JSON.stringify(tool))
  return root
}

function verifyBaseScores(ctx: ExportCheckContext, root: JsonRecord): void {
  const scores = ctx.langfuse.scorePosts
  assert.deepEqual(
    scores.map((score) => [score.name, score.value, score.dataType]),
    [
      ['generation_succeeded', 1, 'BOOLEAN'],
      ['tool_evidence', 1, 'BOOLEAN'],
    ],
  )
  for (const score of scores) {
    assert.match(score.id, /^[0-9a-f]{32}$/u)
    assert.equal(score.traceId, root.traceId)
    assert.equal(score.observationId, root.spanId)
  }
}

export async function verifySanitizedExport(
  ctx: ExportCheckContext,
  sc: ModelScenario,
): Promise<{ batchId: string; recordId: string }> {
  const { batchId, recordId, record, versions, run } = await runSanitizedBatch(ctx, sc)
  await verifyExportPersisted(ctx, sc, batchId, recordId, run)
  verifyDatasetItem(ctx, batchId, recordId, versions)
  const root = verifyTraceSpans(ctx, batchId, recordId, versions, record)
  verifyBaseScores(ctx, root)
  expectSanitizedText(JSON.stringify(ctx.langfuse.requests))
  expectNoSecrets(ctx.harness.output(), [EVALUATION_SECRET_KEY, EVALUATION_PUBLIC_KEY])
  return { batchId, recordId }
}

type ReviewExportCounts = { otelBefore: number; datasetPostsBefore: number }

async function reviewApprovedRecord(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  batchId: string,
  recordId: string,
): Promise<ReviewExportCounts> {
  const counts = {
    otelBefore: ctx.langfuse.otelBodies.length,
    datasetPostsBefore: ctx.langfuse.requests.filter(
      (item) => item.method === 'POST' && item.path === '/api/public/dataset-items',
    ).length,
  }
  const review = await reviewEvaluationRecord(ctx.harness, sc, batchId, recordId, {
    verdict: 'approved',
    score: 4,
    comment: `复核通过 Authorization: Bearer ${SECRET_MARKERS.reviewBearer} ${SECRET_MARKERS.reviewUrl}`,
  })
  assert.equal(review.status, 200, review.text)
  const reviewed = recordOf(review.body).record as JsonRecord
  assert.equal(reviewed.reviewVerdict, 'approved')
  assert.equal(reviewed.reviewScore, 4)
  assert.equal(reviewed.reviewRevision, 1)
  assert.equal(reviewed.exportStatus, 'pending')
  expectSanitizedText(String(reviewed.reviewComment))
  assert.ok(String(reviewed.reviewComment).includes('[REDACTED]'))

  const exported = await exportEvaluationBatch(ctx.harness, sc, batchId)
  const exportBody = recordOfExport(exported)
  assert.equal(exportBody.exported, 1)
  assert.equal(exportBody.pending, 0)
  const afterReview = await waitRecord(ctx, sc, batchId, recordId, (item) => item.exportStatus === 'exported')
  assert.equal(afterReview.reviewRevision, 1)
  return counts
}

function verifyHumanReviewScores(ctx: ExportCheckContext): { verdict: string; score: string } {
  const humanScores = ctx.langfuse.scorePosts.filter((score) => score.name.startsWith('human_review_'))
  assert.deepEqual(
    humanScores.map((score) => [score.name, score.value, score.dataType]),
    [
      ['human_review_verdict', 'approved', 'CATEGORICAL'],
      ['human_review_score', 4, 'NUMERIC'],
    ],
  )
  expectSanitizedText(JSON.stringify(humanScores))
  const verdict = humanScores.find((score) => score.name === 'human_review_verdict')?.id ?? ''
  const score = humanScores.find((score) => score.name === 'human_review_score')?.id ?? ''
  assert.match(verdict, /^[0-9a-f]{32}$/u)
  assert.match(score, /^[0-9a-f]{32}$/u)
  return { verdict, score }
}

type ReviewTarget = {
  batchId: string
  recordId: string
  counts: ReviewExportCounts
  scoreIds: { verdict: string; score: string }
}

async function verifyReviewReexport(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  target: ReviewTarget,
): Promise<void> {
  const { batchId, recordId, counts, scoreIds } = target
  const scoresAfterReview = ctx.langfuse.scorePosts.length
  const exportedAgain = await exportEvaluationBatch(ctx.harness, sc, batchId)
  assert.equal(recordOfExport(exportedAgain).exported, 0)
  assert.equal(ctx.langfuse.scorePosts.length, scoresAfterReview)

  const invalidReview = await reviewEvaluationRecord(ctx.harness, sc, batchId, recordId, {
    verdict: 'approved',
    score: 9,
    comment: '非法分数',
  })
  assert.equal(invalidReview.status, 400)

  const revised = await reviewEvaluationRecord(ctx.harness, sc, batchId, recordId, {
    verdict: 'needs_revision',
    score: 2,
    comment: '需要修订',
  })
  assert.equal(revised.status, 200)
  assert.equal((recordOf(revised.body).record as JsonRecord).reviewRevision, 2)
  const reExported = await exportEvaluationBatch(ctx.harness, sc, batchId)
  assert.equal(recordOfExport(reExported).exported, 1)
  assert.equal(ctx.langfuse.otelBodies.length, counts.otelBefore)
  assert.equal(
    ctx.langfuse.requests.filter(
      (item) => item.method === 'POST' && item.path === '/api/public/dataset-items',
    ).length,
    counts.datasetPostsBefore,
  )
  assert.equal(ctx.langfuse.scores.size, 4)
  assert.equal(ctx.langfuse.scores.get(scoreIds.verdict)?.value, 'needs_revision')
  assert.equal(ctx.langfuse.scores.get(scoreIds.score)?.value, 2)
  assert.ok(
    ctx.langfuse.scorePosts
      .filter((score) => score.name === 'human_review_score')
      .every((score) => score.id === scoreIds.score),
  )
}

export async function verifyReviewIdempotency(
  ctx: ExportCheckContext,
  sc: ModelScenario,
  batchId: string,
  recordId: string,
): Promise<void> {
  const counts = await reviewApprovedRecord(ctx, sc, batchId, recordId)
  const scoreIds = verifyHumanReviewScores(ctx)
  await verifyReviewReexport(ctx, sc, { batchId, recordId, counts, scoreIds })
}
