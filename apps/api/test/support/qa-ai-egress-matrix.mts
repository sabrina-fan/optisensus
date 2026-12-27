import assert from 'node:assert/strict'
import {
  createTestFlowContext,
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from './api-http-test-env.mts'
import { assistantPath, canvasBase, canvasDoc } from './canvas-assistant-http.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './hypit-fixtures.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { identityConfig } from './identity-http-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { SIM005_VERSION, type SimRequestRecord } from './mp-005-simulator-types.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { system } from '../ic-010-parity-prompt.mts'

export type JsonRecord = Record<string, unknown>

export const IC_CANVAS_NAME = 'QA-AI 出口矩阵画布'
export const IC_PROMPT = { prompt: '合成画布助手请求' }
export const GET_NODE_TOOL = {
  name: 'get_node',
  description: '读取授权范围内的单个节点',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: { type: 'string', minLength: 1, maxLength: 128 } },
    required: ['nodeId'],
  },
}
export const NO_GRANT_SYSTEM = system.replace('本轮授权工具：get_node\n', '本轮授权工具：无\n')

const REDACTIONS = {
  keys: [
    'authorization',
    'credentialAlias',
    'namespace',
    'ownerNamespace',
    'owner_namespace',
    'readGrant',
    'secret',
    'secretId',
    'secretKey',
    'sessionToken',
    'signature',
    'uploadGrant',
  ],
  text: [
    'Authorization',
    'Bearer ',
    'Signature=',
    'X-Amz-Signature',
    'ownerNamespace',
    'owner_namespace',
    'q-signature',
    'readGrant',
    'synthetic-secret',
    'uploadGrant',
  ],
}

export type EgressSuite = {
  readonly env: ApiHttpTestEnvironment
  readonly ctx: PermissionContext
  readonly simulator: Mp005Simulator
  readonly receipts: { label: string; response: ApiResponse }[]
  readonly namespaces: string[]
  readonly credentialAliases: string[]
  remember(label: string, response: ApiResponse): ApiResponse
  noteSensitive(namespace: string, ...aliases: string[]): void
  cleanup(): Promise<void>
}

export async function startEgressSuite(label: string): Promise<EgressSuite> {
  const env = await startApiHttpTestEnvironment({
    batch: 'qaai',
    label,
    media: true,
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  const simulator = env.modelsSimulator
  if (!simulator) throw new Error('测试环境未启用 MP-005 模拟器')
  const receipts: { label: string; response: ApiResponse }[] = []
  const namespaces: string[] = []
  const credentialAliases: string[] = []
  return {
    env,
    ctx: createTestFlowContext(env),
    simulator,
    receipts,
    namespaces,
    credentialAliases,
    remember(label, response) {
      receipts.push({ label, response })
      return response
    },
    noteSensitive(namespace, ...aliases) {
      namespaces.push(namespace)
      credentialAliases.push(...aliases)
    },
    cleanup: () => env.stop(),
  }
}

export function record(value: unknown, label: string): JsonRecord {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} 应为对象`)
  return value as JsonRecord
}

export function responseCode(response: ApiResponse): string {
  const body = response.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return ''
  const code = (body as JsonRecord).code
  return typeof code === 'string' ? code : ''
}

export function expectStatus(response: ApiResponse, status: number, label: string): void {
  const code = responseCode(response)
  assert.equal(response.status, status, `${label} 状态码不符${code ? `（${code}）` : ''}`)
}

export function expectContext(value: unknown, group: SyntheticGroup, label: string): void {
  const context = record(value, label)
  assert.deepEqual(
    { ...context, traceId: typeof context.traceId },
    {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      namespace: group.namespace,
      actorId: group.account.userId,
      traceId: 'string',
    },
    `${label} 身份上下文不符`,
  )
}

export function requestsSince(
  simulator: Mp005Simulator,
  start: number,
  method: string,
  path: string,
): SimRequestRecord[] {
  return simulator.requests
    .slice(start)
    .filter((request) => request.method === method && request.path === path)
}

export function oneRequest(
  simulator: Mp005Simulator,
  start: number,
  method: string,
  path: string,
  label: string,
): JsonRecord {
  const requests = requestsSince(simulator, start, method, path)
  assert.equal(requests.length, 1, `${label} 应恰好发出一次 ${method} ${path}`)
  return record(requests[0]!.body, `${label} 请求体`)
}

export function expectedModelContext(canvasId: string, selectedNodeIds: string[]): JsonRecord {
  return {
    project: { id: canvasId, title: IC_CANVAS_NAME, nodeCount: 1, connectionCount: 0 },
    selectedNodeIds,
    nodes: [
      {
        id: 'text-1',
        type: 'text',
        title: '合成笔记',
        text: '合成正文',
        status: 'success',
      },
    ],
    connections: [],
  }
}

export function expectedUserMessage(content: string, canvasId: string, selectedNodeIds: string[]): string {
  const mapping = selectedNodeIds.length
    ? '\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）'
    : ''
  return (
    content +
    mapping +
    '\n\n【当前真实画布上下文 JSON】\n' +
    JSON.stringify(expectedModelContext(canvasId, selectedNodeIds))
  )
}

export function runBody(profileKey: string, content: string, extra: JsonRecord = {}): JsonRecord {
  return {
    purpose: 'text.generate',
    profileKey,
    parameters: IC_PROMPT,
    messages: [{ role: 'user', content }],
    ...extra,
  }
}

export async function createIcCanvas(ctx: PermissionContext, group: SyntheticGroup): Promise<string> {
  const created = await ctx.client.request(canvasBase(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { name: IC_CANVAS_NAME, document: canvasDoc() },
  })
  expectStatus(created, 201, '创建 IC 画布')
  const canvas = record(record(created.body, '创建 IC 画布响应').canvas, 'IC 画布')
  assert.equal(typeof canvas.id, 'string', 'IC 画布缺少 ID')
  return canvas.id as string
}

export async function createIcGrant(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvasId: string,
): Promise<string> {
  const granted = await ctx.client.request(assistantPath(group, canvasId, '/grants'), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { allowedTools: ['get_node'], allowedNodeIds: ['text-1'] },
  })
  expectStatus(granted, 201, '创建 IC 授权')
  const grant = record(record(granted.body, '创建 IC 授权响应').grant, 'IC 授权')
  assert.equal(typeof grant.id, 'string', 'IC 授权缺少 ID')
  return grant.id as string
}

export async function runIc(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvasId: string,
  body: JsonRecord,
): Promise<ApiResponse> {
  return ctx.client.request(assistantPath(group, canvasId, '/run'), {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
}

export function assertInvocationEnvelope(body: JsonRecord, expectedKeys: string[], label: string): void {
  assert.deepEqual(Object.keys(body).sort(), [...expectedKeys].sort(), `${label} 顶层字段不符`)
  assert.equal(body.contractVersion, SIM005_VERSION, `${label} 契约版本不符`)
  assert.match(String(body.idempotencyKey), /^asst-[0-9a-f]+$/u, `${label} 幂等键不符`)
}

function assertNoSensitiveKeys(value: unknown, label: string, path = '$'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSensitiveKeys(item, label, `${path}[${index}]`))
    return
  }
  if (typeof value !== 'object' || value === null) return
  for (const [key, nested] of Object.entries(value)) {
    assert.ok(!REDACTIONS.keys.includes(key), `${label} 在 ${path} 泄露内部字段 ${key}`)
    assertNoSensitiveKeys(nested, label, `${path}.${key}`)
  }
}

export function assertJmParameters(parameters: JsonRecord, expected: JsonRecord, label: string): void {
  assert.deepEqual(parameters, expected, `${label} 解码字段不符`)
}

export function assertSuiteReceiptsRedacted(suite: EgressSuite): void {
  const forbiddenTexts = new Set([
    ...REDACTIONS.text,
    ...suite.namespaces,
    ...suite.credentialAliases,
    suite.env.base,
    suite.env.platform.url,
    suite.simulator.url,
  ])
  for (const item of suite.receipts) {
    assertNoSensitiveKeys(item.response.body, item.label)
    for (const forbidden of forbiddenTexts) {
      if (!forbidden) continue
      assert.ok(
        !item.response.text.includes(forbidden),
        `${item.label} 泄露受限内容：${forbidden === 'synthetic-secret' ? '合成凭据' : '内部值或签名标记'}`,
      )
    }
  }
}
