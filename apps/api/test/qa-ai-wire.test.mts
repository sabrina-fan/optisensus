import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { imageWorkflowsPath, setup } from './support/ic-006-image-workflow-support.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'

test('IC-006 助手在仅支持默认参数的文本档案下拒绝固定采样，不静默降级', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const state = await setup(h, { profileKey: 'image-default' }, '合成草稿')
  const { group } = state.sc
  const model = 'chat-fixture'
  const profileKey = 'bailian-chat-default'
  seedLProfile(h.simulator, group.namespace, {
    profileKey,
    modelId: model,
    provider: 'bailian',
    parameters: {},
  })
  await configureTestModelBudget(h.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model,
  })
  const response = await h.request(imageWorkflowsPath(state.sc, state.projectId) + '/drafts', {
    method: 'POST',
    cookie: group.account.cookie,
    body: { profileKey, idempotencyKey: 'qa-wire-ic006', prompt: '合成海岸' },
  })
  assert.equal(response.status, 400)
  assert.equal((response.body as { code: string }).code, 'MODEL_INVALID_PARAMETERS')
  assert.equal(h.simulator.operations.length, 0)
})

test('MP-005 工作区出口保留多轮逐字输入、零温度和蛇形参数，拒绝夹带实时音频', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const sc = await h.newScenario('ic')
  const profileKey = 'qa-wire-chat'
  seedLProfile(h.simulator, sc.group.namespace, {
    profileKey,
    provider: 'bailian',
    modelId: 'chat-fixture',
    parameters: {
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
      top_p: { type: 'number', min: 0, max: 1 },
      max_tokens: { type: 'integer', min: 1, max: 32 },
    },
  })
  const messages = [
    { role: 'system', content: '  第一行\r\n\n保留“𠀀”  ' },
    { role: 'user', content: '历史\\n' },
    { role: 'assistant', content: '答\t案' },
    { role: 'user', content: '  末行\n' },
  ]
  const parameters = { temperature: 0, top_p: 0.75, max_tokens: 32 }
  const send = (key: string, params: Record<string, number>, extra: Record<string, unknown> = {}) =>
    h.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody(key, { profileKey, parameters: params, input: { messages, ...extra } }),
    })
  const orders = () =>
    h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
  const rejected = await send('qa-wire-rt', parameters, {
    realtime: { format: 'pcm_s16le', channels: 1, sampleRate: 24000 },
  })
  assert.equal(rejected.status, 400)
  assert.equal(orders().length, 0)
  const tooLong = await send('qa-wire-over', { ...parameters, max_tokens: 33 })
  assert.equal(tooLong.status, 400)
  assert.equal((tooLong.body as { code: string }).code, 'MODEL_INVALID_PARAMETERS')
  assert.equal(h.simulator.operations.length, 0)
  const result = invocationOf(await send('qa-wire-ok', parameters), 202)
  assert.equal(result.status, 'succeeded')
  assert.equal(h.simulator.operations.length, 1)
  const order = orders().find((r) => (r.body as { idempotencyKey: string }).idempotencyKey === 'qa-wire-ok')
  assert.equal(order?.claims?.ownerNamespace, sc.group.namespace)
  const body = order?.body as { contractVersion: string; parameters: unknown; input: { messages: unknown } }
  assert.equal(body.contractVersion, '0.8.0')
  assert.deepEqual(body.parameters, parameters)
  assert.deepEqual(body.input, { messages })
  assert.equal(
    createHash('sha256').update(JSON.stringify(body.input.messages)).digest('hex'),
    '88c0189f3655d74dafcc897d94b66c59179e3cae64203b449259440ba454d3c9',
  )
})
