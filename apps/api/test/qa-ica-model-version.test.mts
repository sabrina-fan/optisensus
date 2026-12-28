import { openingIdFor } from './support/permissions-http-flow.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { noGrantSystem } from './ic-010-parity-prompt.mts'
import { createHash } from 'node:crypto'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { channel } from 'node:diagnostics_channel'
import type { IncomingMessage } from 'node:http'
import { after, test } from 'node:test'
import { runHistoryLong } from './support/ic-010-history-long.mts'
import assert from 'node:assert/strict'
import {
  createAssistantCanvas,
  createGrant,
  listChanges,
  runAssistant,
} from './support/canvas-assistant-http.mts'
import { startAssistantSuite, runBody } from './support/canvas-assistant-suite.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'

const suite = await startAssistantSuite()
const { harness, next } = suite
after(() => harness.close())
const sim = harness.simulator
const endpoint = '/v1/models/invocations'
async function scenario(profileKey = 'canvas-chat') {
  const sc = await next()
  const { id } = await createAssistantCanvas(harness, sc)
  const modelId = 'vendor-l-' + profileKey + '-v1'
  const expectedModel = { modelId, configVersion: 1 }
  const payload = { ...runBody(undefined, profileKey), idempotencyKey: 'turn', expectedModel }
  const send = (body: Record<string, unknown> = payload) => runAssistant(harness, sc, id, body)
  const publish = () => sim.publish(sc.group.namespace, profileKey, { modelId })
  return { id, sc, expectedModel, profileKey, payload, publish, send }
}
async function funded(sc: Awaited<ReturnType<typeof next>>, model: string) {
  const { workspaceId, account } = sc.group
  await configureTestModelBudget(harness.base, account, {
    entitlementId: openingIdFor(sc.group.namespace),
    workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model,
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
  return async (count: number) => {
    const r = await harness.request(usagePath(sc, '/summary'), { cookie: account.cookie })
    assert.equal(r.status, 200)
    const bill = r.body as SummaryView
    assert.equal(bill.totals.reservedAmount, 0)
    assert.equal(bill.totals.settledAmount, count * 6)
    assert.equal(bill.ledgerEntries.filter((row) => row.kind === 'settle').length, count)
    assert.equal(bill.reservations.length, count || 1)
    for (const row of bill.reservations) {
      assert.equal(row.model, model)
      assert.equal(row.status, count ? 'settled' : 'released')
      if (count) assert.ok(row.usageId)
    }
    if (count) assert.equal(new Set(bill.reservations.map((row) => row.usageId)).size, count)
  }
}
function observe() {
  const start = sim.requests.length
  const ops = sim.operations.length
  const requests = () => sim.requests.slice(start)
  const posts = () =>
    requests()
      .filter((r) => r.method === 'POST' && r.path === endpoint)
      .map(
        (r) =>
          r.body as {
            expectedModel: unknown
            idempotencyKey: string
            input: { messages: { content: string }[] }
          },
      )
  const accepted = () =>
    sim.operations.slice(ops).filter((op) => op.kind === 'submit' && op.providerRequestId)
  const lookups = () =>
    requests()
      .filter((r) => r.path === endpoint + '/lookup')
      .map((r) => new URLSearchParams(r.search).get('idempotencyKey'))
  return { posts, accepted, lookups }
}
// 在本地模拟器收到 HTTP 请求时发布同型号的新配置，不依赖定时器。
async function during<T>(action: () => Promise<T>, onRequest: (path: string) => void) {
  const events = channel('http.server.request.start')
  const host = new URL(sim.url).host
  function handle(event: unknown) {
    const { request } = event as { request: IncomingMessage }
    if (request.headers.host === host && request.url) onRequest(request.url.split('?')[0]!)
  }
  events.subscribe(handle)
  try {
    return await action()
  } finally {
    events.unsubscribe(handle)
  }
}
for (const repeated of [true, false]) {
  test(`IC-010 只读进度文字不能绕过${repeated ? '重复调用保护' : '十二步上限'}`, async () => {
    const { send, id, sc, profileKey } = await scenario('canvas-query')
    const { grant } = await createGrant(harness, sc, id, {
      allowedTools: ['query_canvas_nodes'],
      allowedNodeIds: ['text-1'],
    })
    const base = await harness.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody('query-base', { profileKey }),
    })
    const invocation = invocationOf(base, 202)
    let steps = 0
    const result = await during(
      () => send({ ...runBody(grant.id, profileKey), idempotencyKey: 'queries' }),
      (path) => {
        if (path !== endpoint) return
        steps++
        const keyword = repeated ? '合成' : '合成' + steps
        const call = { id: 'q-' + steps, name: 'query_canvas_nodes', arguments: { keyword } }
        sim.overrideNext(202, {
          contractVersion: SIM005_VERSION,
          traceId: 'trace-query-' + steps,
          replayed: false,
          invocation: { ...invocation, output: { text: '查询中' + steps, toolCalls: [call] } },
        })
      },
    )
    assert.equal(result.status, 422, result.text)
    assert.equal((result.body as { code: string }).code, 'ASSISTANT_INVOCATION_FAILED')
    assert.equal(steps, repeated ? 2 : 12)
    assert.deepEqual(await listChanges(harness, sc, id), [])
  })
}

test('IC-010 旧客户端未传版本，首次工具回执已知 v1，续跑受理前同型号发布 v2 必须拒单', async () => {
  const { send, id, sc, profileKey, expectedModel, publish } = await scenario('canvas-get-node')
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  const base = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('step', { profileKey }),
  })
  sim.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-step',
    replayed: false,
    invocation: {
      ...invocationOf(base, 202),
      output: { text: '', toolCalls: [{ id: 'read', name: 'get_node', arguments: { nodeId: 'text-1' } }] },
    },
  })
  const observed = observe()
  let posts = 0
  const result = await during(
    () => send({ ...runBody(grant.id, profileKey), idempotencyKey: 'read' }),
    (path) => {
      if (path === endpoint && ++posts === 2) publish()
    },
  )
  assert.equal(posts, 2)
  assert.equal(result.status, 409)
  assert.equal((result.body as { code: string }).code, 'MODEL_CONFIG_CHANGED')
  assert.deepEqual(observed.posts()[1]?.expectedModel, expectedModel)
  assert.equal(observed.accepted().length, 0)
  assert.deepEqual(await listChanges(harness, sc, id), [])
})
for (const media of [false, true]) {
  test(
    'IC-010 ' +
      (media ? '媒体' : '普通') +
      '对话首轮沿用页面选定的配置，受理前同型号换版拒单，不产生用量或提案',
    async () => {
      const { send, payload, expectedModel, publish, id, sc } = await scenario()
      const checkBill = await funded(sc, expectedModel.modelId)
      const grantId = media
        ? (
            await createGrant(harness, sc, id, {
              allowedTools: ['hypit_media_inspect'],
              allowedNodeIds: ['text-1'],
            })
          ).grant.id
        : undefined
      const observed = observe()
      const result = await during(
        () => send({ ...payload, grantId }),
        (path) => {
          if (path === endpoint) publish()
        },
      )
      assert.equal(result.status, 409)
      assert.equal((result.body as { code: string }).code, 'MODEL_CONFIG_CHANGED')
      assert.deepEqual(
        observed.posts().map((p) => p.expectedModel),
        [expectedModel],
      )
      assert.equal(observed.accepted().length, 0)
      assert.deepEqual(await listChanges(harness, sc, id), [])
      await checkBill(0)
    },
  )
}
// 三册正文约 44 KiB。保留前十轮长归档和最近六轮短消息，单笔检查点路径仍覆盖完整计费与重放。
async function withArchive() {
  const base = await scenario()
  for (let i = 1; i <= 16; i++) {
    const response = await base.send({
      ...base.payload,
      ...runBody(undefined, base.profileKey, '夜'.repeat(i <= 10 ? 3980 : 2000) + i),
      idempotencyKey: 'winter' + i,
      ...(i === 1 ? {} : { previousTurnKey: 'winter' + (i - 1) }),
    })
    assert.equal(response.status, 200)
  }
  const body = {
    ...base.payload,
    previousTurnKey: 'winter16',
    compression: { ...base.expectedModel, canvasVersion: 1, accepted: true },
  }
  const checkBill = await funded(base.sc, base.expectedModel.modelId)
  return { ...base, checkBill, body, run: () => base.send(body) }
}
test('IC-010 检查点预检后、HTTP 受理前换版，保留明确的拒单状态，不调用主模型', async () => {
  const { expectedModel, publish, run, checkBill } = await withArchive()
  const observed = observe()
  const response = await during(run, (path) => {
    if (path === endpoint) publish()
  })
  const calls = observed.posts()
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0]?.expectedModel, expectedModel)
  assert.match(calls[0]!.input.messages[0]!.content, /长期对话检查点/u)
  assert.equal(observed.accepted().length, 0)
  assert.equal(response.status, 409)
  assert.equal((response.body as { code: string }).code, 'MODEL_CONFIG_CHANGED')
  await checkBill(0)
})
test('IC-010 检查点与主调用受理后主回执丢失且换版，原键查回，重开不重发', async () => {
  const { run, publish, body, send, expectedModel, checkBill } = await withArchive()
  const observed = observe()
  let count = 0
  let published = 0
  const response = await during(run, (path) => {
    if (path === endpoint && ++count === 2) sim.loseNextResponseAfterCommit()
    if (path === endpoint + '/lookup' && !published) published = publish()
  })
  assert.equal(published, 2)
  assert.equal(response.status, 200, response.text.slice(0, 100))
  const calls = observed.posts()
  assert.deepEqual(
    calls.map((p) => p.expectedModel),
    [expectedModel, expectedModel],
  )
  assert.ok(observed.lookups().includes(calls[1]!.idempotencyKey))
  assert.deepEqual(
    observed.accepted().map((op) => op.configVersion),
    [1, 1],
  )
  const receipt = response.body as {
    summaries: { invocationId: string }[]
    invocation: { invocationId: string }
  }
  assert.deepEqual(
    [receipt.summaries[0]?.invocationId, receipt.invocation.invocationId],
    observed.accepted().map((op) => op.invocationId),
  )
  const replay = await run()
  assert.equal(replay.status, 200)
  assert.deepEqual(replay.body, response.body)
  const changed = await send({
    ...body,
    expectedModel: { ...expectedModel, configVersion: 2 },
    compression: { ...body.compression, configVersion: 2 },
  })
  assert.ok(changed.status >= 400)
  assert.equal(observed.posts().length, 2)
  await checkBill(2)
})
for (const lost of [1, 2]) {
  test(
    'IC-010 ' + (lost === 1 ? '摘要' : '主调用') + '受理后回执及首次查单均中断，换版重试只查旧单',
    async () => {
      const { run, publish, sc, profileKey, checkBill } = await withArchive()
      const observed = observe()
      let calls = 0
      let version = 0
      const failed = await during(run, (path) => {
        if (path === endpoint && ++calls === lost) sim.loseNextResponseAfterCommit()
        if (path === endpoint + '/lookup') {
          if (!version) version = publish()
          sim.failNext(503, 'PLATFORM_UNAVAILABLE')
        }
      })
      assert.ok(failed.status >= 400)
      assert.equal(version, 2)
      assert.equal(observed.accepted().length, lost)
      const start = observed.lookups().length
      const retry = await run()
      const recovered = observed.lookups().slice(start)
      for (const original of observed.posts()) assert.ok(recovered.includes(original.idempotencyKey))
      assert.equal(observed.posts().length, lost)
      if (lost === 1) {
        assert.equal(retry.status, 409)
        assert.equal((retry.body as { code: string }).code, 'MODEL_CONFIG_CHANGED')
      } else {
        assert.equal(retry.status, 200, retry.text.slice(0, 120))
        const receipt = retry.body as {
          summaries: { invocationId: string }[]
          invocation: { invocationId: string }
        }
        assert.deepEqual(
          [receipt.summaries[0]?.invocationId, receipt.invocation.invocationId],
          observed.accepted().map((op) => op.invocationId),
        )
      }
      await checkBill(lost)
      sim.setAuthorization(sc.group.namespace, profileKey, 'revoked', null)
      assert.equal((await run()).status, 403)
      assert.equal(observed.posts().length, lost)
    },
  )
}
test('IC-010 禁止伪造模型字段或让摘要同意与对话档案不一致', async () => {
  const { send, payload, expectedModel } = await scenario()
  const observed = observe()
  const compression = { accepted: true, canvasVersion: 1, ...expectedModel }
  for (const patch of [
    { modelId: 'other' },
    { configVersion: 2 },
    { configVersion: 0 },
    { provider: 'fake' },
  ]) {
    const result = await send({ ...payload, compression, expectedModel: { ...expectedModel, ...patch } })
    assert.equal(result.status, 400)
  }
  assert.equal(observed.posts().length, 0)
})

async function configureText(sc: Awaited<ReturnType<typeof next>>, text: string) {
  const response = await harness.api(sc, '/system-prompts', {
    method: 'PUT',
    body: { text, image: '不混入图片', video: '不混入视频', workflow: '', workflowAgent: '' },
  })
  assert.equal(response.status, 200)
}

test('IC-010 工作空间文本指令在助手与检查点前，历史和摘要请求分别保留原文', async () => {
  const { sc, run, checkBill } = await withArchive()
  await configureText(sc, '  暮蓝🌙\r\n松林 \t')
  const observed = observe()
  const response = await run()
  assert.equal(response.status, 200)
  assert.equal(observed.posts().length, 2)
  const [checkpoint, main] = observed.posts()
  const prefix = '暮蓝🌙\r\n松林\n\n'
  const instruction = checkpoint!.input.messages[0]!.content
  assert.ok(instruction.startsWith(prefix))
  assert.equal(
    createHash('sha256').update(instruction.slice(prefix.length)).digest('hex'),
    'a0023d32d84dfe880d7e266188109aa06378b94742eebf4afce745f8e00be302',
  )
  assert.deepEqual(main!.input.messages[0], {
    role: 'system',
    content: prefix + noGrantSystem,
  })
  await configureText(sc, '下一轮使用')
  await harness.restart()
  assert.deepEqual((await run()).body, response.body)
  assert.equal(observed.posts().length, 2)
  await checkBill(2)
})

for (const lost of [1, 2]) {
  test('IC-010 第' + lost + '个回执丢失后更换文本指令，只能继续查询同一轮已受理的步骤', async () => {
    const { sc, run, checkBill } = await withArchive()
    await configureText(sc, '旧的文本指令')
    const observed = observe()
    let count = 0
    const failed = await during(run, (path) => {
      if (path === endpoint && ++count === lost) sim.loseNextResponseAfterCommit()
      if (path === endpoint + '/lookup') sim.failNext(503, 'PLATFORM_UNAVAILABLE')
    })
    assert.ok(failed.status >= 400)
    assert.equal(observed.accepted().length, lost)
    await configureText(sc, '新的文本指令')
    await harness.restart()
    const retry = await run()
    assert.equal(retry.status, lost === 1 ? 409 : 200)
    if (lost === 1) assert.equal((retry.body as { code: string }).code, 'MODEL_CONFIG_CHANGED')
    assert.equal(observed.posts().length, lost)
    for (const call of observed.posts()) assert.ok(observed.lookups().includes(call.idempotencyKey))
    await checkBill(lost)
  })
}

test('IC-010 长上下文跨两笔检查点，逐笔计量且重放无新调用', () => runHistoryLong(suite))
