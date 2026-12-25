import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { SECRET_MARKERS, type JsonRecord } from './agent-evaluation-langfuse.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'

export type {
  CapturedRequest,
  FakeLangfuse,
  JsonRecord,
  RecordedScore,
} from './agent-evaluation-langfuse.mts'
export { SECRET_MARKERS, startFakeLangfuse } from './agent-evaluation-langfuse.mts'

export const EVALUATION_PUBLIC_KEY = 'pk-eval-synthetic'
export const EVALUATION_SECRET_KEY = 'sk-eval-synthetic'

function recordOf(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : {}
}

export function evaluationPath(sc: ModelScenario, suffix = ''): string {
  const { workspaceId, workbench } = sc.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/evaluations${suffix}`
}

export async function evaluationRequest(
  harness: ModelHarness,
  sc: ModelScenario,
  suffix: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Promise<ApiResponse> {
  return harness.request(evaluationPath(sc, suffix), {
    cookie: options.cookie ?? sc.group.account.cookie,
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export async function seedEvaluationProfiles(harness: ModelHarness, sc: ModelScenario): Promise<void> {
  for (const profileKey of ['canvas-create', 'canvas-chat']) {
    seedLProfile(harness.simulator, sc.group.namespace, {
      profileKey,
      modelId: `vendor-l-${profileKey}-v1`,
    })
  }
}

export function toolCase(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    caseKey: 'case-tool',
    contentApproved: true,
    criteria: '工具调用与结果正确',
    messages: [
      {
        role: 'user',
        content: `请创建合成画布笔记 Authorization: Bearer ${SECRET_MARKERS.bearer} api_key=${SECRET_MARKERS.apiKey} 素材 ${SECRET_MARKERS.signedUrl} ${SECRET_MARKERS.dataUri}`,
      },
    ],
    ...overrides,
  }
}

export function evaluationBatchBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '合成 Agent 评测批次',
    purpose: 'text.generate',
    profileKey: 'canvas-create',
    parameters: { prompt: '合成评测请求' },
    allowedTools: ['create_text_node'],
    allowedNodeIds: [],
    exportApproved: true,
    cases: [toolCase()],
    ...overrides,
  }
}

export async function createEvaluationBatch(
  harness: ModelHarness,
  sc: ModelScenario,
  body: Record<string, unknown> = evaluationBatchBody(),
): Promise<JsonRecord> {
  const response = await evaluationRequest(harness, sc, '/batches', { method: 'POST', body })
  assert.equal(response.status, 201, response.text)
  const parsed = recordOf(response.body)
  assert.equal(parsed.status, 'ok')
  return recordOf(parsed.batch)
}

export async function runEvaluationBatch(
  harness: ModelHarness,
  sc: ModelScenario,
  batchId: string,
): Promise<ApiResponse> {
  return evaluationRequest(harness, sc, `/batches/${batchId}/run`, { method: 'POST', body: {} })
}

export async function getEvaluationBatch(
  harness: ModelHarness,
  sc: ModelScenario,
  batchId: string,
  cookie?: string,
): Promise<ApiResponse> {
  return evaluationRequest(harness, sc, `/batches/${batchId}`, cookie === undefined ? {} : { cookie })
}

export async function listEvaluationBatches(
  harness: ModelHarness,
  sc: ModelScenario,
  cookie?: string,
): Promise<ApiResponse> {
  return evaluationRequest(harness, sc, '/batches', cookie === undefined ? {} : { cookie })
}

export async function reviewEvaluationRecord(
  harness: ModelHarness,
  sc: ModelScenario,
  batchId: string,
  recordId: string,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  return evaluationRequest(harness, sc, `/batches/${batchId}/records/${recordId}/review`, {
    method: 'POST',
    body,
  })
}

export async function exportEvaluationBatch(
  harness: ModelHarness,
  sc: ModelScenario,
  batchId: string,
): Promise<ApiResponse> {
  return evaluationRequest(harness, sc, `/batches/${batchId}/export`, { method: 'POST', body: {} })
}

export function recordOfBatch(response: ApiResponse): JsonRecord {
  assert.equal(response.status, 200, response.text)
  return recordOf(response.body)
}

export async function waitFor<T>(
  read: () => Promise<T>,
  ready: (value: T) => boolean,
  timeoutMs = 10000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let last = await read()
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    last = await read()
  }
  assert.ok(ready(last), `等待条件超时：${JSON.stringify(last).slice(0, 500)}`)
  return last
}

export function submitCount(harness: ModelHarness): number {
  return harness.simulator.operations.filter((operation) => operation.kind === 'submit').length
}

export function expectNoSecrets(
  value: unknown,
  markers: readonly string[] = Object.values(SECRET_MARKERS),
): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value)
  for (const marker of markers) assert.ok(!serialized.includes(marker), `不应包含敏感内容：${marker}`)
}

export function expectSanitizedText(value: string): void {
  expectNoSecrets(value)
  assert.ok(!value.includes('?sig='), '不应包含签名查询参数')
  assert.ok(!value.includes('data:image/'), '不应包含原始媒体数据')
}
