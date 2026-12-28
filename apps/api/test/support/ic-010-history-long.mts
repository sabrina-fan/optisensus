import assert from 'node:assert/strict'
import { openingIdFor } from './permissions-http-flow.mts'
import { configureTestModelBudget } from './model-budget-test-api.mts'
import { createAssistantCanvas, runAssistant } from './canvas-assistant-http.mts'
import { runBody, type AssistantSuite } from './canvas-assistant-suite.mts'
import { noGrantSystem } from '../ic-010-parity-prompt.mts'

type Harness = AssistantSuite['harness']
type Scenario = AssistantSuite['initial']
type Model = { modelId: string; configVersion: number }
type Request = {
  expectedModel: unknown
  idempotencyKey: string
  input: { messages: { content: string }[] }
}

async function prepareHistory(harness: Harness, sc: Scenario, profileKey: string, model: Model) {
  const { id } = await createAssistantCanvas(harness, sc)
  for (let i = 1; i <= 16; i++) {
    const r = await runAssistant(harness, sc, id, {
      ...runBody(undefined, profileKey, '夜'.repeat(3980) + i),
      idempotencyKey: 'long-' + i,
      ...(i > 1 ? { previousTurnKey: 'long-' + (i - 1) } : {}),
    })
    assert.equal(r.status, 200)
  }
  await configureTestModelBudget(harness.base, sc.group.account, {
    entitlementId: openingIdFor(sc.group.namespace),
    workspaceId: sc.group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: model.modelId,
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
  return id
}

function modelPosts(harness: Harness, start: number): Request[] {
  return harness.simulator.requests
    .slice(start)
    .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
    .map((r) => r.body as Request)
}

async function checkUsage(harness: Harness, sc: Scenario, count: number) {
  const response = await harness.request(
    '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/usage/summary',
    { cookie: sc.group.account.cookie },
  )
  const bill = response.body as {
    totals: { reservedAmount: number; settledAmount: number }
    reservations: { status: string }[]
  }
  assert.equal(bill.totals.reservedAmount, 0)
  assert.equal(bill.totals.settledAmount, count * 6)
  assert.equal(bill.reservations.filter((x) => x.status === 'settled').length, count)
}

export async function runHistoryLong(suite: AssistantSuite) {
  const { harness, initial: sc } = suite
  const profileKey = 'canvas-chat'
  const model = { modelId: 'vendor-l-canvas-chat-v1', configVersion: 1 }
  const id = await prepareHistory(harness, sc, profileKey, model)
  const start = harness.simulator.requests.length
  const operations = harness.simulator.operations.length
  const run = () =>
    runAssistant(harness, sc, id, {
      ...runBody(undefined, profileKey),
      previousTurnKey: 'long-16',
      idempotencyKey: 'long-17',
      compression: { ...model, canvasVersion: 1, accepted: true },
    })
  const response = await run()
  assert.equal(response.status, 200)
  const calls = modelPosts(harness, start)
  assert.deepEqual(
    calls.map((c) => c.expectedModel),
    [model, model, model],
  )
  assert.equal(new Set(calls.map((c) => c.idempotencyKey)).size, 3)
  for (const c of calls.slice(0, 2)) assert.match(c.input.messages[0]!.content, /长期对话检查点/u)
  assert.deepEqual(calls[2]!.input.messages[0], { role: 'system', content: noGrantSystem })
  const body = response.body as {
    checkpointThrough: number
    contextStart: number
    summaries: { invocationId: string }[]
    invocation: { invocationId: string }
  }
  assert.equal(body.checkpointThrough, 13)
  assert.equal(body.contextStart, 14)
  const accepted = harness.simulator.operations
    .slice(operations)
    .filter((x) => x.kind === 'submit' && x.providerRequestId)
  assert.deepEqual(
    [...body.summaries, body.invocation].map((row) => row.invocationId),
    accepted.map((row) => row.invocationId),
  )
  assert.deepEqual((await run()).body, response.body)
  assert.equal(modelPosts(harness, start).length, 3)
  await checkUsage(harness, sc, 3)
}
