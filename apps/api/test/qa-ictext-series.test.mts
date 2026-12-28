import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setup, imageWorkflowsPath } from './support/ic-006-image-workflow-support.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'

// InfiniteCanvas 7db82413 creative-workflow-workspace.tsx:605–606,1892–1910.
// 手工展开九段，省略拆分规则。空风格不列变量，省略风格时使用模板默认值。
test('IC-006 无系统词系列首尾档逐字保留转义和变量，越界与重放不加单', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const { sc, projectId, bindingId } = await setup(h, { profileKey: 'image-default' }, '合成')
  const { group } = sc
  seedLProfile(h.simulator, group.namespace, {
    profileKey: 'planner',
    modelId: 'ic-planner',
    parameters: { temperature: { type: 'number' } },
  })
  await configureTestModelBudget(h.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'ic-planner',
  })
  const subject = '  雨“甲”\\雨\n再来！ $& {{style}}  '
  const post = (count: number) =>
    h.request(imageWorkflowsPath(sc, projectId) + '/drafts', {
      cookie: group.account.cookie,
      method: 'POST',
      body: {
        bindingId,
        profileKey: 'planner',
        idempotencyKey: 'series-edge-' + count,
        count,
        variables: count === 1 ? { subject, style: '' } : { subject },
        systemPrompt: '   ',
      },
    })
  const sent = () => modelRequests(h.simulator).map(modelSubmitBody)
  for (const count of [0, 21]) assert.equal((await post(count)).status, 400)
  assert.deepEqual(sent(), [])
  for (const [count, hash] of [
    [1, '3833991e7de761b380561b0d0b9017dd01bca80fa48e0ae2965214d2e6669ec1'],
    [20, '096a37a523aec8454a96ae7227f9d98a716a7fb37590b7ae394d71315b7cdd82'],
  ] as const) {
    const start = sent().length
    const at = h.simulator.operations.length
    const result = await post(count)
    assert.equal(result.status, 200)
    assert.deepEqual(result.body, { drafts: [{ title: '第 1 张', prompt: 'synthetic:ic-planner:v1' }] })

    assert.equal(sent().length, start + 1)
    const body = sent()[start]!
    assert.deepEqual((await post(count)).body, result.body)
    const accepted = h.simulator.operations.slice(at).filter((op) => op.kind === 'submit')
    assert.equal(accepted.length, 1)
    assert.ok(h.simulator.invocation(group.namespace, accepted[0]!.invocationId)?.usageId)
    for (const retry of sent().slice(start + 1)) {
      assert.equal(retry.idempotencyKey, body.idempotencyKey)
      assert.deepEqual(retry.input, body.input)
      assert.deepEqual(retry.parameters, body.parameters)
    }
    assertSeries(body, hash)
  }
})

function assertSeries(body: Record<string, unknown>, hash: string) {
  assert.equal(body.purpose, 'text.generate')
  assert.equal(body.profileKey, 'planner')
  assert.deepEqual(body.parameters, {})
  const { messages } = body.input as { messages: { content: string }[] }
  assert.deepEqual(Object.keys(body.input as object), ['messages'])
  assert.deepEqual(
    messages.map((m) => ({ ...m, content: createHash('sha256').update(m.content).digest('hex') })),
    [{ role: 'user', content: hash }],
  )
}
