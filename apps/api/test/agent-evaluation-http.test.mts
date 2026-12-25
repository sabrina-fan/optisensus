import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createAssistantCanvas, runAssistant } from './support/canvas-assistant-http.mts'
import {
  EVALUATION_PUBLIC_KEY,
  EVALUATION_SECRET_KEY,
  createEvaluationBatch,
  evaluationBatchBody,
  evaluationPath,
  evaluationRequest,
  expectNoSecrets,
  exportEvaluationBatch,
  getEvaluationBatch,
  listEvaluationBatches,
  recordOfBatch,
  runEvaluationBatch,
  seedEvaluationProfiles,
  startFakeLangfuse,
  toolCase,
  type FakeLangfuse,
} from './support/agent-evaluation-http.mts'
import type { JsonRecord } from './support/agent-evaluation-http.mts'
import { verifyReviewIdempotency, verifySanitizedExport } from './support/agent-evaluation-export-checks.mts'
import { verifyAuditAndMetrics, verifyOfflineResend } from './support/agent-evaluation-resilience-checks.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { waitRecord } from './support/agent-evaluation-export-checks.mts'

let harness: ModelHarness
let langfuse: FakeLangfuse

function recordOfBody(response: { body: unknown }): JsonRecord {
  return typeof response.body === 'object' && response.body !== null ? (response.body as JsonRecord) : {}
}

async function newEvaluationScenario(workbench: 'ic' | 'cy' = 'ic'): Promise<ModelScenario> {
  const sc = await harness.newScenario(workbench)
  if (workbench === 'ic') await seedEvaluationProfiles(harness, sc)
  return sc
}

async function enableExport(): Promise<void> {
  harness.setEnv({
    OPTISENSUS_AGENT_EVALUATION_EXPORT_ENABLED: 'true',
    OPTISENSUS_AGENT_EVALUATION_LANGFUSE_BASE_URL: langfuse.url,
    OPTISENSUS_AGENT_EVALUATION_LANGFUSE_PUBLIC_KEY: EVALUATION_PUBLIC_KEY,
    OPTISENSUS_AGENT_EVALUATION_LANGFUSE_SECRET_KEY: EVALUATION_SECRET_KEY,
    OPTISENSUS_AGENT_EVALUATION_LANGFUSE_TIMEOUT_MS: '2000',
  })
  await harness.restart()
}

async function createBatchRequest(
  sc: ModelScenario,
  body: Record<string, unknown>,
  cookie?: string,
): Promise<{ status: number; body: unknown; text: string }> {
  return evaluationRequest(harness, sc, '/batches', {
    method: 'POST',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

async function verifyValidationErrors(sc: ModelScenario): Promise<JsonRecord> {
  const unapproved = await createBatchRequest(
    sc,
    evaluationBatchBody({ cases: [toolCase({ contentApproved: false })] }),
  )
  assert.equal(unapproved.status, 400)
  assert.equal((unapproved.body as JsonRecord).code, 'EVALUATION_CONTENT_NOT_APPROVED')
  const missingApproval = await createBatchRequest(
    sc,
    evaluationBatchBody({ cases: [toolCase({ contentApproved: undefined })] }),
  )
  assert.equal(missingApproval.status, 400)
  const extraField = await createBatchRequest(
    sc,
    evaluationBatchBody({ cases: [toolCase({ conversation: '未批准会话内容' })] }),
  )
  assert.equal(extraField.status, 400)
  const badTool = await createBatchRequest(sc, evaluationBatchBody({ allowedTools: ['unknown_tool'] }))
  assert.equal(badTool.status, 400)
  const badKey = await createBatchRequest(
    sc,
    evaluationBatchBody({ cases: [toolCase({ caseKey: 'bad/id' })] }),
  )
  assert.equal(badKey.status, 400)
  const identityTamper = await createBatchRequest(sc, evaluationBatchBody({ workspaceId: 'other-workspace' }))
  assert.equal(identityTamper.status, 400)
  const noCookie = await harness.request(evaluationPath(sc, '/batches'))
  assert.equal(noCookie.status, 401)

  const valid = await createBatchRequest(sc, evaluationBatchBody({ exportApproved: false }))
  assert.equal(valid.status, 201, valid.text)
  const batch = recordOfBody(valid).batch as JsonRecord
  assert.equal(batch.exportApproved, false)
  const batchText = JSON.stringify(batch)
  assert.ok(!batchText.includes('ownerNamespace'))
  expectNoSecrets(batchText, [sc.group.namespace, sc.group.account.userId])
  return batch
}

async function verifyTenantAndRoleIsolation(
  sc: ModelScenario,
  other: { cookie: string },
  viewer: { cookie: string },
  batch: JsonRecord,
): Promise<void> {
  const otherList = await listEvaluationBatches(harness, sc, other.cookie)
  assert.equal(otherList.status, 200)
  assert.deepEqual((otherList.body as JsonRecord).batches, [])
  const otherGet = await getEvaluationBatch(harness, sc, String(batch.id), other.cookie)
  assert.equal(otherGet.status, 404)
  assert.equal((otherGet.body as JsonRecord).code, 'EVALUATION_BATCH_NOT_FOUND')
  const otherRun = await evaluationRequest(harness, sc, `/batches/${String(batch.id)}/run`, {
    method: 'POST',
    body: {},
    cookie: other.cookie,
  })
  assert.equal(otherRun.status, 404)

  const viewerList = await listEvaluationBatches(harness, sc, viewer.cookie)
  assert.equal(viewerList.status, 200)
  assert.deepEqual((viewerList.body as JsonRecord).batches, [])
  const viewerCreate = await createBatchRequest(sc, evaluationBatchBody(), viewer.cookie)
  assert.equal(viewerCreate.status, 403)

  const cy = await newEvaluationScenario('cy')
  const cyCreate = await createBatchRequest(cy, evaluationBatchBody())
  assert.equal(cyCreate.status, 403)
  assert.equal((cyCreate.body as JsonRecord).code, 'EVALUATION_WORKBENCH_FORBIDDEN')
}

async function verifyUnapprovedExportSkipped(sc: ModelScenario, batch: JsonRecord): Promise<void> {
  const skipped = await exportEvaluationBatch(harness, sc, String(batch.id))
  const skippedExport = recordOfBody(skipped).export as JsonRecord
  assert.equal(skipped.status, 200)
  assert.equal(skippedExport.enabled, true)
  assert.equal(skippedExport.approved, false)
  assert.equal(skippedExport.skipped, 'EXPORT_NOT_APPROVED')
  assert.equal(skippedExport.attempted, 0)
  assert.deepEqual(langfuse.requests, [])
}

before(async () => {
  langfuse = await startFakeLangfuse()
  harness = await startModelHarness({
    extraEnv: {
      LANGFUSE_HOST: langfuse.url,
      LANGFUSE_BASE_URL: langfuse.url,
      LANGFUSE_PUBLIC_KEY: 'pk-generic-synthetic',
      LANGFUSE_SECRET_KEY: 'sk-generic-synthetic',
      OTEL_EXPORTER_OTLP_ENDPOINT: langfuse.url,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${langfuse.url}/v1/traces`,
    },
  })
})

after(async () => {
  if (harness !== undefined) await harness.close()
  if (langfuse !== undefined) await langfuse.close()
})

test('默认关闭且存在通用 Langfuse/OTLP 环境时，普通 API、报错、Agent 调用和评测批次零出站', async () => {
  langfuse.reset()
  const sc = await newEvaluationScenario()
  const capabilities = await harness.api(sc, '/capabilities?purpose=text.generate')
  assert.equal(capabilities.status, 200)
  const missing = await harness.request('/v1/workbench/missing', { cookie: sc.group.account.cookie })
  assert.ok(missing.status >= 400)
  const canvas = await createAssistantCanvas(harness, sc)
  const assistant = await runAssistant(harness, sc, canvas.id, {
    purpose: 'text.generate',
    profileKey: 'canvas-chat',
    parameters: { prompt: '合成普通助手请求' },
    messages: [{ role: 'user', content: '普通 Agent 合成消息' }],
  })
  assert.equal(assistant.status, 200, assistant.text)
  assert.match(String((assistant.body as JsonRecord).reply), /^synthetic:vendor-l-canvas-chat-v1:v1/u)
  const batch = await createEvaluationBatch(harness, sc)
  const run = await runEvaluationBatch(harness, sc, String(batch.id))
  const runBody = recordOfBatch(run)
  const records = runBody.records as JsonRecord[]
  assert.equal(records.length, 1)
  assert.equal(records[0]?.recordStatus, 'completed')
  assert.equal(records[0]?.exportStatus, 'pending')
  const exported = await exportEvaluationBatch(harness, sc, String(batch.id))
  const exportBody = recordOfBody(exported).export as JsonRecord
  assert.equal(exportBody.enabled, false)
  assert.equal(exportBody.skipped, 'EXPORT_DISABLED')
  assert.equal(exportBody.exported, 0)
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.deepEqual(langfuse.requests, [])
})

test('输入校验、内容批准、用户与工作台隔离及只读角色限制', async () => {
  langfuse.reset()
  const sc = await newEvaluationScenario()
  const other = await harness.addMember(sc)
  const viewer = await harness.addViewer(sc)
  const batch = await verifyValidationErrors(sc)
  await verifyTenantAndRoleIsolation(sc, other, viewer, batch)
  await verifyUnapprovedExportSkipped(sc, batch)
})

test('显式启用后按批次导出脱敏样例、工具证据、版本与评分，并可复核和离线幂等补传', async () => {
  await enableExport()
  const sc = await newEvaluationScenario()
  const ctx = { harness, langfuse }
  const { batchId, recordId } = await verifySanitizedExport(ctx, sc)
  await verifyReviewIdempotency(ctx, sc, batchId, recordId)
  await verifyOfflineResend(ctx, sc)
  await verifyAuditAndMetrics(ctx, sc)
})

test('评测记录与导出保留百炼三字段 token 用量，缺失费用保持为空而不伪造为零', async () => {
  await enableExport()
  langfuse.reset()
  const sc = await newEvaluationScenario()
  seedLProfile(harness.simulator, sc.group.namespace, {
    profileKey: 'canvas-tokens',
    modelId: 'vendor-l-canvas-chat-v1',
    usageShape: 'tokens-only',
  })
  const batch = await createEvaluationBatch(
    harness,
    sc,
    evaluationBatchBody({
      profileKey: 'canvas-tokens',
      allowedTools: [],
      cases: [toolCase({ caseKey: 'case-tokens', contentApproved: true })],
    }),
  )
  const batchId = String(batch.id)
  const run = await runEvaluationBatch(harness, sc, batchId)
  assert.equal(run.status, 200, run.text)
  const record = (recordOfBatch(run).records as JsonRecord[])[0]!
  const recordId = String(record.recordId)
  assert.equal(record.recordStatus, 'completed')
  assert.deepEqual(record.usage, {
    inputTokens: 4,
    outputTokens: 2,
    totalTokens: 6,
    providerFeeMicros: null,
  })

  const exported = await exportEvaluationBatch(harness, sc, batchId)
  assert.equal(exported.status, 200, exported.text)
  const ctx = { harness, langfuse }
  const persisted = await waitRecord(ctx, sc, batchId, recordId, (item) => item.exportStatus === 'exported')
  assert.deepEqual(persisted.usage, record.usage)
  const datasetItem = langfuse.requests.find(
    (item) => item.method === 'POST' && item.path === '/api/public/dataset-items',
  )
  assert.ok(datasetItem)
  const expectedOutput = (datasetItem.body as JsonRecord).expectedOutput as JsonRecord
  assert.deepEqual(expectedOutput.usage, record.usage)
  assert.ok(!JSON.stringify(expectedOutput.usage).includes('providerFeeMicros":0'))
})
