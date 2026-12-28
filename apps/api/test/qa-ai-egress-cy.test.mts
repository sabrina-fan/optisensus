import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RECIPE_PATCH_SCHEMA } from '../src/edit-revision/patches.ts'
import { createEditFixture, createLayoutFlow } from './support/edit-approval-http-flow.mts'
import { revReq } from './support/edit-revision-http-flow.mts'
import type { ApiResponse } from './support/identity-http-client.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import {
  assertSuiteReceiptsRedacted,
  expectContext,
  expectStatus,
  oneRequest,
  record,
  responseCode,
  startEgressSuite,
  type EgressSuite,
  type JsonRecord,
} from './support/qa-ai-egress-matrix.mts'

type CySuiteSetup = {
  readonly suite: EgressSuite
  readonly fixture: Awaited<ReturnType<typeof createEditFixture>>
  readonly profileKey: string
  readonly modelId: string
  send(idempotencyKey: string, parameters: JsonRecord, prompt: string): Promise<ApiResponse>
}

async function prepareCySuite(suite: EgressSuite): Promise<CySuiteSetup> {
  const fixture = await createEditFixture(suite.ctx, 'qa-ai-cy-egress')
  const group = fixture.target.group
  suite.noteSensitive(group.namespace, 'qa-ai-cy-secret')
  const profileKey = 'qa-ai-cy-recipe'
  const modelId = 'vendor-qa-ai-recipe-patch-v1'
  seedLProfile(suite.simulator, group.namespace, {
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
    suite.ctx,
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
  return {
    suite,
    fixture,
    profileKey,
    modelId,
    send: (idempotencyKey, parameters, prompt) =>
      revReq(suite.ctx, fixture.target, editId, '/patches/generate', {
        method: 'POST',
        body: { ...base, parameters, prompt, idempotencyKey },
      }),
  }
}

function assertCyXhighRequest(cy: CySuiteSetup, request: JsonRecord, parameters: JsonRecord): void {
  assert.deepEqual(Object.keys(request).sort(), [
    'context',
    'contractVersion',
    'idempotencyKey',
    'input',
    'parameters',
    'profileKey',
    'purpose',
  ])
  assert.equal(request.contractVersion, SIM005_VERSION)
  assert.match(String(request.idempotencyKey), /^cyrev-[0-9a-f]+$/u)
  expectContext(request.context, cy.fixture.target.group, 'CY xhigh')
  assert.equal(request.purpose, 'recipe.patch')
  assert.equal(request.profileKey, cy.profileKey)
  assert.equal(request.expectedModel, undefined)
  assert.deepEqual(request.parameters, parameters)
  const input = record(request.input, 'CY xhigh input')
  assert.deepEqual(Object.keys(input).sort(), ['messages', 'responseFormat'])
  assert.deepEqual(input.responseFormat, {
    type: 'json_schema',
    name: 'cy_recipe_patch',
    schema: RECIPE_PATCH_SCHEMA,
  })
  const messages = input.messages as { role: string; content: string }[]
  assert.equal(messages.length, 2)
  assert.equal(messages[0]?.role, 'system')
  assert.equal(
    messages[0]?.content,
    '你是 CY·Studio 结构化改片配方助手。仅允许输出符合 JSON Schema 的声明式补丁（set_title、set_timeline、replace_asset），严禁输出任何 Shell 命令、脚本或文件路径。',
  )
  assert.equal(messages[1]?.role, 'user')
  const prefix = '请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：调整标题与节奏\n上下文：'
  assert.ok(messages[1]?.content.startsWith(prefix), 'CY 用户消息前缀不符')
  const context = record(JSON.parse(messages[1]!.content.slice(prefix.length)), 'CY 用户上下文')
  assert.equal(record(context.template, 'CY 模板上下文').templateId, cy.fixture.template.templateId)
  assert.equal(record(context.edit, 'CY 编辑上下文').command, 'revise-layout')
  assert.deepEqual(context.annotations, [])
  assert.equal(context.replacementAsset, null)
}

function assertCyXhighResponse(cy: CySuiteSetup, response: ApiResponse, parameters: JsonRecord): void {
  const body = record(response.body, 'CY xhigh 响应')
  const workspace = record(body.workspace, 'CY xhigh workspace')
  const patch = (workspace.patches as JsonRecord[]).find((entry) => entry.id === body.patchId)
  assert.ok(patch, 'CY xhigh 回执缺少补丁')
  const invocation = record(patch.modelInvocation, 'CY xhigh modelInvocation')
  assert.deepEqual(invocation.parameters, parameters)
  assert.equal(invocation.profileKey, cy.profileKey)
  assert.equal(invocation.modelId, cy.modelId)
  assert.equal(invocation.configVersion, 1)
}

async function verifyCyXhigh(cy: CySuiteSetup): Promise<void> {
  const parameters = { reasoning_effort: 'xhigh', temperature: 0.25, top_p: 0.7, max_tokens: 768 }
  const start = cy.suite.simulator.requests.length
  const response = await cy.send('qa-ai-cy-xhigh', parameters, '  调整标题与节奏  ')
  cy.suite.remember('CY xhigh 回执', response)
  expectStatus(response, 201, 'CY xhigh')
  const request = oneRequest(cy.suite.simulator, start, 'POST', '/v1/models/invocations', 'CY xhigh')
  assertCyXhighRequest(cy, request, parameters)
  assertCyXhighResponse(cy, response, parameters)
}

async function verifyCyBoundary(cy: CySuiteSetup): Promise<void> {
  const parameters = { reasoning_effort: 'none', temperature: 0, top_p: 1, max_tokens: 32_768 }
  const start = cy.suite.simulator.requests.length
  const boundary = await cy.send('qa-ai-cy-boundary', parameters, '保留零温度与上限')
  cy.suite.remember('CY 边界回执', boundary)
  expectStatus(boundary, 201, 'CY 边界')
  assert.deepEqual(
    oneRequest(cy.suite.simulator, start, 'POST', '/v1/models/invocations', 'CY 边界').parameters,
    parameters,
  )

  const operationsBefore = cy.suite.simulator.operations.filter((op) => op.kind === 'submit').length
  const invalid = await cy.send(
    'qa-ai-cy-over-limit',
    { ...parameters, max_tokens: 32_769 },
    '超过上限必须拒绝',
  )
  cy.suite.remember('CY 超限回执', invalid)
  assert.ok(invalid.status >= 400 && invalid.status < 500, `CY 超限状态码不符：${invalid.status}`)
  assert.ok(responseCode(invalid).length > 0, 'CY 超限错误缺少 code')
  assert.equal(
    cy.suite.simulator.operations.filter((op) => op.kind === 'submit').length,
    operationsBefore,
    '超限参数不得进入模型受理',
  )
}

test('QA-AI CY 出口矩阵：推理档位、边界参数与脱敏回执', { timeout: 240_000 }, async (t) => {
  const suite = await startEgressSuite('QA-AI CY 离线出口矩阵')
  t.after(() => suite.cleanup())
  const cy = await prepareCySuite(suite)
  await t.test('CY 推理档位、采样、上限与版本回执命中最终请求', () => verifyCyXhigh(cy))
  await t.test('CY 零温度与最大输出边界、超限零受理', () => verifyCyBoundary(cy))
  await t.test('脱敏回执：全部成功与拒单响应不含凭据、内部命名空间或签名地址', () =>
    assertSuiteReceiptsRedacted(suite),
  )
})

test('SH-AI-MODE 改片配方按完整 Schema 选择提示词 JSON，保留参数', async (t) => {
  const suite = await startEgressSuite('SH-AI-MODE 改片')
  t.after(() => suite.cleanup())
  const cy = await prepareCySuite(suite)
  suite.simulator.setCapabilityExtra({
    capabilities: ['recipe.patch', 'text.generate'],
    provider: 'bailian',
    chatModes: {
      api: 'chat.completions',
      nativeTools: true,
      strictJsonSchema: true,
      jsonSchema: false,
      promptJson: true,
      evidence: '模拟',
      limitations: '仅严格',
    },
  })
  const start = suite.simulator.requests.length
  const result = await cy.send('mode-prompt', { temperature: 0 }, '调整标题')
  expectStatus(result, 201, '改片')
  const request = oneRequest(suite.simulator, start, 'POST', '/v1/models/invocations', '改片')
  const input = record(request.input, '改片请求')
  assert.deepEqual(input.responseFormat, { type: 'prompt_json' })
  assert.deepEqual(request.expectedModel, { modelId: cy.modelId, configVersion: 1 })
  assert.deepEqual(request.parameters, { temperature: 0 })
  assert.ok(JSON.stringify((input.messages as { content: string }[])[0]!.content).includes('replace_asset'))
  assert.ok(
    (input.messages as { content: string }[])[0]!.content.includes(JSON.stringify(RECIPE_PATCH_SCHEMA)),
  )
})
