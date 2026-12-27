import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RECIPE_PATCH_SCHEMA } from '../src/edit-revision/patches.ts'
import { system } from './ic-010-parity-prompt.mts'
import {
  createTestFlowContext,
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from './support/api-http-test-env.mts'
import { assistantPath, canvasBase, canvasDoc } from './support/canvas-assistant-http.mts'
import { createEditFixture, createLayoutFlow } from './support/edit-approval-http-flow.mts'
import { revReq } from './support/edit-revision-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { ApiResponse } from './support/identity-http-client.mts'
import { identityConfig } from './support/identity-http-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { setupTranscriptionBase } from './support/jm-004-transcription-happy.mts'
import { transcribe } from './support/jm-004-http-support.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import type { Mp005Simulator } from './support/mp-005-simulator.mts'
import { SIM005_VERSION, type SimRequestRecord } from './support/mp-005-simulator-types.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'

type JsonRecord = Record<string, unknown>

const IC_CANVAS_NAME = 'QA-AI 出口矩阵画布'
const IC_PROMPT = { prompt: '合成画布助手请求' }
const GET_NODE_TOOL = {
  name: 'get_node',
  description: '读取授权范围内的单个节点',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: { type: 'string', minLength: 1, maxLength: 128 } },
    required: ['nodeId'],
  },
}
const NO_GRANT_SYSTEM = system.replace('本轮授权工具：get_node\n', '本轮授权工具：无\n')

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

function record(value: unknown, label: string): JsonRecord {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} 应为对象`)
  return value as JsonRecord
}

function responseCode(response: ApiResponse): string {
  const body = response.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return ''
  const code = (body as JsonRecord).code
  return typeof code === 'string' ? code : ''
}

function expectStatus(response: ApiResponse, status: number, label: string): void {
  const code = responseCode(response)
  assert.equal(response.status, status, `${label} 状态码不符${code ? `（${code}）` : ''}`)
}

function expectContext(value: unknown, group: SyntheticGroup, label: string): void {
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

function requestsSince(
  simulator: Mp005Simulator,
  start: number,
  method: string,
  path: string,
): SimRequestRecord[] {
  return simulator.requests
    .slice(start)
    .filter((request) => request.method === method && request.path === path)
}

function oneRequest(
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

function expectedModelContext(canvasId: string, selectedNodeIds: string[]): JsonRecord {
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

function expectedUserMessage(content: string, canvasId: string, selectedNodeIds: string[]): string {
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

function runBody(profileKey: string, content: string, extra: JsonRecord = {}): JsonRecord {
  return {
    purpose: 'text.generate',
    profileKey,
    parameters: IC_PROMPT,
    messages: [{ role: 'user', content }],
    ...extra,
  }
}

async function createIcCanvas(ctx: PermissionContext, group: SyntheticGroup): Promise<string> {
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

async function createIcGrant(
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

async function runIc(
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

function assertInvocationEnvelope(body: JsonRecord, expectedKeys: string[], label: string): void {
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

function assertJmParameters(parameters: JsonRecord, expected: JsonRecord, label: string): void {
  assert.deepEqual(parameters, expected, `${label} 解码字段不符`)
}

test('QA-AI 出口矩阵：IC、CY、JM 的最终模型请求、版本校验与脱敏回执', { timeout: 240_000 }, async (t) => {
  const env: ApiHttpTestEnvironment = await startApiHttpTestEnvironment({
    batch: 'qaai',
    label: 'QA-AI 离线出口矩阵',
    media: true,
    models: true,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  t.after(() => env.stop())

  const ctx = createTestFlowContext(env)
  const simulator = env.modelsSimulator
  assert.ok(simulator, '测试环境未启用 MP-005 模拟器')
  const namespaces: string[] = []
  const credentialAliases: string[] = []
  const receipts: { label: string; response: ApiResponse }[] = []
  const remember = (label: string, response: ApiResponse) => {
    receipts.push({ label, response })
    return response
  }
  const noteSensitive = (namespace: string, ...aliases: string[]) => {
    namespaces.push(namespace)
    credentialAliases.push(...aliases)
  }

  await t.test('IC 工具 schema、上下文与首次工具调用命中最终请求', async () => {
    const group = await createSyntheticGroup(ctx, 'qa-ai-ic-schema', 'ic')
    noteSensitive(group.namespace, 'qa-ai-ic-schema-secret')
    const modelId = 'vendor-qa-ai-canvas-get-node-v1'
    seedLProfile(simulator, group.namespace, {
      profileKey: 'qa-ai-ic-schema',
      modelId,
      credentialAlias: 'qa-ai-ic-schema-secret',
      parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
    })
    const canvasId = await createIcCanvas(ctx, group)
    const grantId = await createIcGrant(ctx, group, canvasId)
    const start = simulator.requests.length
    const content = '  读取授权节点\t“𠀀”与\\反斜杠  '
    const response = await runIc(
      ctx,
      group,
      canvasId,
      runBody('qa-ai-ic-schema', content, {
        grantId,
        expectedModel: { modelId, configVersion: 1 },
        selectedNodeIds: ['text-1'],
        idempotencyKey: 'qa-ai-ic-schema-first',
      }),
    )
    remember('IC 工具 schema 回执', response)
    expectStatus(response, 200, 'IC 工具 schema')
    assert.equal(record(response.body, 'IC 工具 schema 回执').reply, '已读取画布')

    const requests = requestsSince(simulator, start, 'POST', '/v1/models/invocations')
    assert.equal(requests.length, 2, 'IC 工具 schema 应包含首次调用与工具回传调用')
    const first = record(requests[0]!.body, 'IC 工具 schema 首次请求')
    const second = record(requests[1]!.body, 'IC 工具 schema 工具历史请求')
    assert.notEqual(first.idempotencyKey, second.idempotencyKey, 'IC 工具调用的两步幂等键不得相同')
    assertInvocationEnvelope(
      first,
      [
        'contractVersion',
        'context',
        'expectedModel',
        'idempotencyKey',
        'input',
        'parameters',
        'profileKey',
        'purpose',
      ],
      'IC 工具 schema',
    )
    expectContext(first.context, group, 'IC 工具 schema')
    assert.deepEqual(first.expectedModel, {
      modelId,
      configVersion: 1,
    })
    assert.equal(first.purpose, 'text.generate')
    assert.equal(first.profileKey, 'qa-ai-ic-schema')
    assert.deepEqual(first.parameters, IC_PROMPT)
    const context = expectedModelContext(canvasId, ['text-1'])
    const mappedUser =
      content +
      '\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）'
    assert.deepEqual(first.input, {
      tools: [GET_NODE_TOOL],
      historyRange: { start: 1, end: 1 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: expectedUserMessage(content, canvasId, ['text-1']) },
      ],
    })

    assertInvocationEnvelope(
      second,
      [
        'contractVersion',
        'context',
        'expectedModel',
        'idempotencyKey',
        'input',
        'parameters',
        'profileKey',
        'purpose',
      ],
      'IC 工具历史',
    )
    expectContext(second.context, group, 'IC 工具历史')
    assert.deepEqual(second.expectedModel, { modelId, configVersion: 1 })
    assert.equal(second.purpose, 'text.generate')
    assert.equal(second.profileKey, 'qa-ai-ic-schema')
    assert.deepEqual(second.parameters, IC_PROMPT)
    const readNodeResult = {
      node: {
        id: 'text-1',
        type: 'text',
        title: '合成笔记',
        position: { x: 0, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { status: 'success', content: '合成正文' },
      },
      canvasContext: context,
    }
    assert.deepEqual(second.input, {
      tools: [GET_NODE_TOOL],
      historyRange: { start: 1, end: 1 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: mappedUser },
        {
          role: 'assistant',
          content: '已完成画布工具调用',
          toolCalls: [{ id: 'call-1', name: 'get_node', arguments: { nodeId: 'text-1' } }],
        },
        {
          role: 'tool',
          name: 'get_node',
          toolCallId: 'call-1',
          content: JSON.stringify(readNodeResult),
        },
      ],
    })
  })

  await t.test('IC 多轮保留原始消息顺序、缺省上下文与每轮历史边界', async () => {
    const group = await createSyntheticGroup(ctx, 'qa-ai-ic-history', 'ic')
    noteSensitive(group.namespace, 'qa-ai-ic-history-secret')
    seedLProfile(simulator, group.namespace, {
      profileKey: 'qa-ai-ic-history',
      modelId: 'vendor-qa-ai-ic-history-v1',
      credentialAlias: 'qa-ai-ic-history-secret',
      parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
    })
    const canvasId = await createIcCanvas(ctx, group)
    const modelId = 'vendor-qa-ai-ic-history-v1'
    const expectedModel = { modelId, configVersion: 1 }
    const rawUsers = [
      '  保留\r\n第一行\t“𠀀”  ',
      '  第二行\n带“引号”与\\反斜杠  ',
      '  末轮：标点、😀、重复重复  ',
    ] as const
    const reply = `synthetic:${modelId}:v1`
    const expectedHistory: JsonRecord[] = []

    for (const [index, rawUser] of rawUsers.entries()) {
      const start = simulator.requests.length
      const response = await runIc(
        ctx,
        group,
        canvasId,
        runBody('qa-ai-ic-history', rawUser, {
          expectedModel,
          idempotencyKey: `qa-ai-ic-history-${index + 1}`,
          ...(index === 0 ? {} : { previousTurnKey: `qa-ai-ic-history-${index}` }),
        }),
      )
      remember(`IC 多轮第 ${index + 1} 轮回执`, response)
      expectStatus(response, 200, `IC 多轮第 ${index + 1} 轮`)
      assert.equal(record(response.body, 'IC 多轮回执').reply, reply)

      const request = oneRequest(
        simulator,
        start,
        'POST',
        '/v1/models/invocations',
        `IC 多轮第 ${index + 1} 轮`,
      )
      assert.deepEqual(request.expectedModel, expectedModel)
      assert.deepEqual(request.parameters, IC_PROMPT)
      const input = record(request.input, 'IC 多轮 input')
      assert.deepEqual(Object.keys(input).sort(), ['historyRange', 'messages'])
      assert.deepEqual(input.historyRange, {
        start: 1,
        end: 1 + expectedHistory.length,
      })
      assert.deepEqual(input.messages, [
        { role: 'system', content: NO_GRANT_SYSTEM },
        ...expectedHistory,
        { role: 'user', content: rawUser },
      ])

      expectedHistory.push({ role: 'user', content: rawUser }, { role: 'assistant', content: reply })
    }
  })

  await t.test('IC 模型档案版本：旧版本拒单且新版本回执与请求一致', async () => {
    const group = await createSyntheticGroup(ctx, 'qa-ai-ic-version', 'ic')
    noteSensitive(group.namespace, 'qa-ai-ic-version-secret')
    seedLProfile(simulator, group.namespace, {
      profileKey: 'qa-ai-ic-version',
      modelId: 'vendor-qa-ai-ic-version-v1',
      credentialAlias: 'qa-ai-ic-version-secret',
      parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
    })
    const canvasId = await createIcCanvas(ctx, group)
    const modelId = 'vendor-qa-ai-ic-version-v1'
    const v1 = { modelId, configVersion: 1 }
    const v2 = { modelId, configVersion: 2 }

    const firstStart = simulator.requests.length
    const first = await runIc(
      ctx,
      group,
      canvasId,
      runBody('qa-ai-ic-version', '第一版', {
        expectedModel: v1,
        idempotencyKey: 'qa-ai-ic-version-v1',
      }),
    )
    remember('IC 版本 v1 回执', first)
    expectStatus(first, 200, 'IC 版本 v1')
    const firstRequest = oneRequest(simulator, firstStart, 'POST', '/v1/models/invocations', 'IC 版本 v1')
    assert.deepEqual(firstRequest.expectedModel, v1)

    assert.equal(simulator.publish(group.namespace, 'qa-ai-ic-version', { modelId }), 2)
    const rejectedStart = simulator.requests.length
    const acceptedBefore = simulator.operations.filter((op) => op.kind === 'submit').length
    const rejected = await runIc(
      ctx,
      group,
      canvasId,
      runBody('qa-ai-ic-version', '旧版本必须拒绝', {
        expectedModel: v1,
        idempotencyKey: 'qa-ai-ic-version-stale',
      }),
    )
    remember('IC 版本冲突回执', rejected)
    expectStatus(rejected, 409, 'IC 版本冲突')
    assert.equal(responseCode(rejected), 'MODEL_CONFIG_CHANGED')
    const staleRequests = requestsSince(simulator, rejectedStart, 'POST', '/v1/models/invocations')
    assert.equal(staleRequests.length, 1, '旧版本请求应到达中台并携带固定版本')
    assert.deepEqual(record(staleRequests[0]!.body, 'IC 旧版本请求').expectedModel, v1)
    assert.equal(
      simulator.operations.filter((op) => op.kind === 'submit').length,
      acceptedBefore,
      '版本冲突不得生成已受理调用',
    )

    const secondStart = simulator.requests.length
    const second = await runIc(
      ctx,
      group,
      canvasId,
      runBody('qa-ai-ic-version', '第二版', {
        expectedModel: v2,
        idempotencyKey: 'qa-ai-ic-version-v2',
      }),
    )
    remember('IC 版本 v2 回执', second)
    expectStatus(second, 200, 'IC 版本 v2')
    const secondRequest = oneRequest(simulator, secondStart, 'POST', '/v1/models/invocations', 'IC 版本 v2')
    assert.deepEqual(secondRequest.expectedModel, v2)
  })

  await t.test('CY 推理档位、采样、上限与版本回执命中最终请求', async () => {
    const fixture = await createEditFixture(ctx, 'qa-ai-cy-egress')
    const group = fixture.target.group
    noteSensitive(group.namespace, 'qa-ai-cy-secret')
    const profileKey = 'qa-ai-cy-recipe'
    const modelId = 'vendor-qa-ai-recipe-patch-v1'
    seedLProfile(simulator, group.namespace, {
      profileKey,
      modelId,
      purpose: 'recipe.patch',
      provider: 'bailian',
      credentialAlias: 'qa-ai-cy-secret',
      capabilities: ['recipe.patch'],
      parameters: {
        reasoning_effort: {
          type: 'enum',
          enum: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
          required: false,
        },
        temperature: { type: 'number', min: 0, max: 2, required: false },
        top_p: { type: 'number', min: 0, max: 1, required: false },
        max_tokens: { type: 'integer', min: 1, max: 32_768, required: false },
      },
    })
    const { editId } = await createLayoutFlow(
      ctx,
      fixture.target,
      fixture.snapshot.snapshotId,
      fixture.proposalId,
    )
    const base = {
      templateId: fixture.template.templateId,
      templateVersion: fixture.template.version,
      profileKey,
      annotationIds: [],
      expectedRevision: 1,
      expectedFlowVersion: 1,
    }
    const send = (idempotencyKey: string, parameters: JsonRecord, prompt: string) =>
      revReq(ctx, fixture.target, editId, '/patches/generate', {
        method: 'POST',
        body: { ...base, parameters, prompt, idempotencyKey },
      })

    const xhighParameters = {
      reasoning_effort: 'xhigh',
      temperature: 0.25,
      top_p: 0.7,
      max_tokens: 768,
    }
    const xhighStart = simulator.requests.length
    const xhigh = await send('qa-ai-cy-xhigh', xhighParameters, '  调整标题与节奏  ')
    remember('CY xhigh 回执', xhigh)
    expectStatus(xhigh, 201, 'CY xhigh')
    const xhighRequest = oneRequest(simulator, xhighStart, 'POST', '/v1/models/invocations', 'CY xhigh')
    assert.deepEqual(Object.keys(xhighRequest).sort(), [
      'context',
      'contractVersion',
      'idempotencyKey',
      'input',
      'parameters',
      'profileKey',
      'purpose',
    ])
    assert.equal(xhighRequest.contractVersion, SIM005_VERSION)
    assert.match(String(xhighRequest.idempotencyKey), /^cyrev-[0-9a-f]+$/u)
    expectContext(xhighRequest.context, group, 'CY xhigh')
    assert.equal(xhighRequest.purpose, 'recipe.patch')
    assert.equal(xhighRequest.profileKey, profileKey)
    assert.equal(xhighRequest.expectedModel, undefined)
    assert.deepEqual(xhighRequest.parameters, xhighParameters)
    const xhighInput = record(xhighRequest.input, 'CY xhigh input')
    assert.deepEqual(Object.keys(xhighInput).sort(), ['messages', 'responseFormat'])
    assert.deepEqual(xhighInput.responseFormat, {
      type: 'json_schema',
      name: 'cy_recipe_patch',
      schema: RECIPE_PATCH_SCHEMA,
    })
    const xhighMessages = xhighInput.messages as { role: string; content: string }[]
    assert.equal(xhighMessages.length, 2)
    assert.equal(xhighMessages[0]?.role, 'system')
    assert.equal(
      xhighMessages[0]?.content,
      '你是 CY·Studio 结构化改片配方助手。仅允许输出符合 JSON Schema 的声明式补丁（set_title、set_timeline、replace_asset），严禁输出任何 Shell 命令、脚本或文件路径。',
    )
    assert.equal(xhighMessages[1]?.role, 'user')
    const prefix = '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：调整标题与节奏\n上下文：'
    assert.ok(xhighMessages[1]?.content.startsWith(prefix), 'CY 用户消息前缀不符')
    const context = record(JSON.parse(xhighMessages[1]!.content.slice(prefix.length)), 'CY 用户上下文')
    assert.equal(record(context.template, 'CY 模板上下文').templateId, fixture.template.templateId)
    assert.equal(record(context.edit, 'CY 编辑上下文').command, 'revise-layout')
    assert.deepEqual(context.annotations, [])
    assert.equal(context.replacementAsset, null)

    const xhighBody = record(xhigh.body, 'CY xhigh 响应')
    const xhighWorkspace = record(xhighBody.workspace, 'CY xhigh workspace')
    const xhighPatch = (xhighWorkspace.patches as JsonRecord[]).find(
      (patch) => patch.id === xhighBody.patchId,
    )
    assert.ok(xhighPatch, 'CY xhigh 回执缺少补丁')
    const xhighInvocation = record(xhighPatch.modelInvocation, 'CY xhigh modelInvocation')
    assert.deepEqual(xhighInvocation.parameters, xhighParameters)
    assert.equal(xhighInvocation.profileKey, profileKey)
    assert.equal(xhighInvocation.modelId, modelId)
    assert.equal(xhighInvocation.configVersion, 1)

    const boundaryParameters = {
      reasoning_effort: 'none',
      temperature: 0,
      top_p: 1,
      max_tokens: 32_768,
    }
    const boundaryStart = simulator.requests.length
    const boundary = await send('qa-ai-cy-boundary', boundaryParameters, '保留零温度与上限')
    remember('CY 边界回执', boundary)
    expectStatus(boundary, 201, 'CY 边界')
    const boundaryRequest = oneRequest(simulator, boundaryStart, 'POST', '/v1/models/invocations', 'CY 边界')
    assert.deepEqual(boundaryRequest.parameters, boundaryParameters)

    const operationsBefore = simulator.operations.filter((op) => op.kind === 'submit').length
    const invalid = await send(
      'qa-ai-cy-over-limit',
      { ...boundaryParameters, max_tokens: 32_769 },
      '超过上限必须拒绝',
    )
    remember('CY 超限回执', invalid)
    assert.ok(invalid.status >= 400 && invalid.status < 500, `CY 超限状态码不符：${invalid.status}`)
    assert.ok(responseCode(invalid).length > 0, 'CY 超限错误缺少 code')
    assert.equal(
      simulator.operations.filter((op) => op.kind === 'submit').length,
      operationsBefore,
      '超限参数不得进入模型受理',
    )
  })

  const jmCases = [
    {
      label: 'JM language 别名',
      profileKey: 'qa-ai-jm-language',
      fields: {
        language: { type: 'string' as const, required: false },
        transcribeModel: { type: 'string' as const, required: false },
        hints: { type: 'string' as const, required: false },
        keywords: { type: 'string' as const, required: false },
        hotwordWeight: { type: 'integer' as const, required: false },
      },
      modelParameters: { language: 'en', hints: '会被规范化', hotwordWeight: 2 },
      expected: {
        language: 'en',
        transcribeModel: 'small',
        hints: '可能出现的词语：合成词，末字',
        keywords: '合成词，末字',
        hotwordWeight: 2,
      },
    },
    {
      label: 'JM language_hints 全字段',
      profileKey: 'qa-ai-jm-language-hints',
      fields: {
        language_hints: { type: 'string' as const, required: false },
        transcribeModel: { type: 'string' as const, required: false },
        hints: { type: 'string' as const, required: false },
        input_text: { type: 'string' as const, required: false },
        inputText: { type: 'string' as const, required: false },
        prompt: { type: 'string' as const, required: false },
        keywords: { type: 'string' as const, required: false },
        hotwordWeight: { type: 'integer' as const, required: false },
      },
      modelParameters: {
        input_text: '输入𠀀',
        inputText: '提示原文',
        hotwordWeight: 3,
      },
      expected: {
        language_hints: 'zh',
        transcribeModel: 'small',
        hints: '可能出现的词语：合成词，末字',
        input_text: '输入𠀀',
        inputText: '提示原文',
        prompt: '大家好，今天和大家聊一聊。可能出现的词语：合成词，末字。',
        keywords: '合成词，末字',
        hotwordWeight: 3,
      },
    },
    {
      label: 'JM languageHints 显式值',
      profileKey: 'qa-ai-jm-language-upper',
      fields: {
        languageHints: { type: 'string' as const, required: false },
        transcribeModel: { type: 'string' as const, required: false },
        keywords: { type: 'string' as const, required: false },
        hotwordWeight: { type: 'integer' as const, required: false },
      },
      modelParameters: { languageHints: 'yue', hotwordWeight: 1 },
      expected: {
        languageHints: 'yue',
        transcribeModel: 'small',
        keywords: '合成词，末字',
        hotwordWeight: 1,
      },
    },
  ] as const

  for (const item of jmCases) {
    await t.test(item.label, async () => {
      const alias = `${item.profileKey}-secret`
      const base = await setupTranscriptionBase(ctx, env.platform, simulator, item.profileKey)
      noteSensitive(base.group.namespace, alias)
      seedLProfile(simulator, base.group.namespace, {
        profileKey: item.profileKey,
        modelId: 'vendor-qa-ai-asr-v1',
        purpose: 'speech.transcribe',
        provider: 'bailian',
        credentialAlias: alias,
        capabilities: ['speech.transcribe'],
        parameters: item.fields,
      })
      const start = simulator.requests.length
      const response = await transcribe(ctx, base.group, base.project.id, base.task.id, {
        modelProfileKey: item.profileKey,
        transcribeModel: 'small',
        keywords: '合成词, 末字；合成词',
        modelParameters: item.modelParameters,
      })
      remember(`${item.label} 回执`, response)
      expectStatus(response, 202, item.label)
      const responseBody = record(response.body, `${item.label} 响应`)
      assert.equal(responseBody.status, 'ok')
      const transcription = record(responseBody.transcription, `${item.label} transcription`)
      assert.equal(transcription.profileKey, item.profileKey)
      assert.equal(transcription.transcribeModel, 'small')
      assert.equal(transcription.keywords, '合成词，末字')
      assertJmParameters(
        record(transcription.parameters, `${item.label} 回执参数`),
        item.expected,
        item.label,
      )

      const request = oneRequest(simulator, start, 'POST', '/v1/speech/transcriptions', item.label)
      assert.deepEqual(Object.keys(request).sort(), [
        'context',
        'contractVersion',
        'idempotencyKey',
        'model',
        'source',
      ])
      assert.equal(request.contractVersion, '0.5.0')
      expectContext(request.context, base.group, item.label)
      assert.match(String(request.idempotencyKey), /^jm-/u)
      assert.deepEqual(request.model, {
        purpose: 'speech.transcribe',
        profileKey: item.profileKey,
        parameters: item.expected,
      })
      const source = record(request.source, `${item.label} source`)
      assert.deepEqual(Object.keys(source), ['readGrant'])
      const grant = record(source.readGrant, `${item.label} readGrant`)
      assert.deepEqual(Object.keys(grant).sort(), ['byteSize', 'expiresAt', 'objectVersion', 'sha256', 'url'])
      assert.equal(grant.sha256, base.benchmark.sha256)
      assert.equal(grant.byteSize, base.benchmark.byteSize)
      assert.equal(typeof grant.objectVersion, 'string')
      assert.ok((grant.objectVersion as string).length > 0, `${item.label} 缺少对象版本`)
      assert.ok(String(grant.url).startsWith(env.platform.url + '/'), `${item.label} 临时读授权地址来源不符`)
      assert.ok(Number.isFinite(Date.parse(String(grant.expiresAt))), `${item.label} 授权过期时间无效`)
      const requestRecord = requestsSince(simulator, start, 'POST', '/v1/speech/transcriptions')[0]!
      assert.equal(requestRecord.claims?.ownerNamespace, base.group.namespace)
      assert.equal(requestRecord.claims?.actorId, base.group.account.userId)
      assert.match(requestRecord.claims?.scope ?? '', /(?:^| )speech\.execute(?:$| )/u)
    })
  }

  await t.test('脱敏回执：全部成功与拒单响应不含凭据、内部命名空间或签名地址', () => {
    const forbiddenTexts = new Set([
      ...REDACTIONS.text,
      ...namespaces,
      ...credentialAliases,
      env.base,
      env.platform.url,
      simulator.url,
    ])
    for (const item of receipts) {
      assertNoSensitiveKeys(item.response.body, item.label)
      for (const forbidden of forbiddenTexts) {
        if (!forbidden) continue
        assert.ok(
          !item.response.text.includes(forbidden),
          `${item.label} 泄露受限内容：${forbidden === 'synthetic-secret' ? '合成凭据' : '内部值或签名标记'}`,
        )
      }
    }
  })
})
