import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import {
  analysisApi,
  analysisBody,
  analysisOf,
  speechApi,
  speechBody,
  speechOf,
  synthesisApi,
  synthesisBody,
  synthesisOf,
} from './support/mp-006-test-support.mts'
import { adminSqlTransaction } from '@optisensus/database'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer, request } from 'node:http'
import { after, beforeEach, test } from 'node:test'
import {
  SPEECH_MODEL,
  FEE,
  createRule,
  putBudget,
  SYNC_MODEL,
  activeHarness as harness,
  configureModelBudget,
  newModelScenario,
  submission,
  submit,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

// 模拟平台已经生成回执，但业务进程尚未收到响应。
let hold: (() => Promise<void>) | undefined
const proxy = createServer((req, res) => {
  const upstream = request(
    harness.simulator.url + req.url,
    { method: req.method, headers: req.headers },
    (reply) => {
      const forward = () => {
        res.writeHead(reply.statusCode!, reply.headers)
        reply.pipe(res)
      }
      if (req.method !== 'POST' || !hold) return forward()
      const pause = hold
      hold = undefined
      void pause().then(forward)
    },
  )
  upstream.on('error', () => res.destroy())
  req.pipe(upstream)
})

beforeEach(async () => {
  if (proxy.listening) return
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const address = proxy.address()
  assert.ok(address && typeof address === 'object')
  const database = new URL(harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  database.searchParams.set('options', '-c timezone=UTC -c lock_timeout=750ms')
  harness.setEnv({
    OPTISENSUS_ASSETS_DATABASE_URL: database.href,
    TC_PLATFORM_REQUEST_TIMEOUT_MS: '3000',
    TC_PLATFORM_BASE_URL: `http://127.0.0.1:${address.port}`,
  })
  await harness.restart()
})
after(() => {
  proxy.closeAllConnections()
  proxy.close()
})

function replayed(response: Awaited<ReturnType<typeof submit>>) {
  assert.equal(response.status, 200, response.text)
  const body = response.body as { replayed: boolean; invocation: { invocationId: string } }
  assert.equal(body.replayed, true)
  assert.ok(body.invocation.invocationId)
  return body.invocation
}

function delayReceipt() {
  const gate = new EventEmitter()
  const accepted = once(gate, 'received')
  const resumed = once(gate, 'resume')
  hold = async () => {
    gate.emit('received')
    await resumed
  }
  return { accepted, resume: () => gate.emit('resume') }
}

test('首发已受理尚无回执，同键重放 403 不能释放，首发仍结算一次', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () => submit(sc, 'inflight-denied')
  const gate = delayReceipt()
  const first = send()
  try {
    await Promise.race([gate.accepted, first.then((r) => assert.fail(r.text))])
    harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
    assert.equal((await send()).status, 403)
    assert.equal((await summary(sc)).totals.reservedAmount, 150)
  } finally {
    gate.resume()
    await first
  }
  const original = submission(await first)
  assert.equal((await summary(sc)).totals.settledAmount, 17)
  assert.equal(replayed(await send()).invocationId, original.invocationId)
  const after = await summary(sc)
  assert.equal(after.totals.settledAmount, 17)
  assert.equal(after.totals.reservedAmount, 0)
  assert.equal(after.ledgerEntries.filter((e) => e.kind === 'release').length, 0)
  assert.equal(after.ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
})

test('首发超时且 review 写入失败，重启后重放被拒仍保留并可补结算', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () => submit(sc, 'timeout-review-down')
  const gate = delayReceipt()
  try {
    const first = send()
    await Promise.race([gate.accepted, first.then((r) => assert.fail(r.text))])
    const [reservation] = (await summary(sc)).reservations
    assert.ok(reservation)
    await adminSqlTransaction(harness.adminUrl, async (execute) => {
      await execute("SET LOCAL idle_in_transaction_session_timeout = '10s'")
      await execute('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', ['budget:' + reservation.taskId])
      assert.equal((await first).status, 503)
    })
    assert.match(harness.output(), /budget\.review_mark_failed/u)
    assert.equal(
      (await summary(sc)).ledgerEntries.some((e) => e.kind === 'review'),
      false,
    )
  } finally {
    gate.resume()
  }
  await harness.restart()
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  assert.equal((await send()).status, 403)
  assert.equal((await summary(sc)).totals.reservedAmount, 150)
  const original = replayed(await send())
  assert.equal(replayed(await send()).invocationId, original.invocationId)
  const result = await summary(sc)
  assert.equal(result.totals.settledAmount, 17)
  assert.equal(result.totals.reservedAmount, 0)
  assert.equal(result.ledgerEntries.filter((e) => e.kind === 'release').length, 0)
  assert.equal(result.ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
})

for (const [purpose, profileKey, api, body, orderId] of [
  [
    'speech.transcribe',
    'transcription-default',
    speechApi,
    speechBody,
    (r: Awaited<ReturnType<typeof submit>>) => speechOf(r, 202).transcriptionId,
  ],
  [
    'speech.analyze',
    'analysis-default',
    analysisApi,
    analysisBody,
    (r: Awaited<ReturnType<typeof submit>>) => analysisOf(r, 202).analysisId,
  ],
  [
    'speech.synthesize',
    'synthesis-default',
    synthesisApi,
    synthesisBody,
    (r: Awaited<ReturnType<typeof submit>>) => synthesisOf(r, 202).synthesisId,
  ],
] as const) {
  test(purpose + ' 在途重放 400 保留原单，终态只结算一次', async () => {
    const sc = await harness.newScenario('ic')
    seedLProfile(harness.simulator, sc.group.namespace, {
      purpose,
      profileKey,
      modelId: SPEECH_MODEL,
      parameters: {},
    })
    await putBudget(sc, SPEECH_MODEL, FEE, 1000)
    await createRule(sc, 'speech', purpose, SPEECH_MODEL, [{ unit: FEE, estimateAmount: 100 }])
    const send = () => api(harness, sc, '', { method: 'POST', body: body('inflight-speech') })
    const gate = delayReceipt()
    const first = send()
    try {
      await Promise.race([gate.accepted, first.then((r) => assert.fail(r.text))])
      harness.simulator.failNextSpeech(400, 'GRANT_EXPIRED')
      const denied = await send()
      assert.equal(denied.status, 400, denied.text)
      assert.equal((await summary(sc)).totals.reservedAmount, 100)
    } finally {
      gate.resume()
      await first
    }
    const id = orderId(await first)
    assert.ok(id)
    const read = () => api(harness, sc, '/' + id)
    assert.equal((await read()).status, 200)
    assert.equal((await read()).status, 200)
    const result = await summary(sc)
    assert.equal(result.ledgerEntries.filter((e) => e.kind === 'release').length, 0)
    assert.equal(result.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
    assert.equal(result.totals.reservedAmount, 0)
    assert.ok(result.totals.settledAmount > 0)
  })
}

test('明确首发拒绝只释放一次，每个计量项各一笔', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () => submit(sc, 'definite-refusal')
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  assert.equal((await send()).status, 403)
  assert.equal((await send()).status, 409)
  const result = await summary(sc)
  assert.equal(result.totals.reservedAmount, 0)
  assert.equal(result.ledgerEntries.filter((e) => e.kind === 'settle').length, 0)
  assert.deepEqual(
    result.ledgerEntries
      .filter((e) => e.kind === 'release')
      .map((e) => e.reservedDelta)
      .sort((a, b) => a - b),
    [-100, -50],
  )
})

for (const denyReplay of [true, false]) {
  test(denyReplay ? '两次明确拒绝等最后一次才释放' : '首发迟到的拒绝不能释放已受理的重放', async () => {
    const sc = await newModelScenario({ modelId: SYNC_MODEL })
    await configureModelBudget(sc, SYNC_MODEL)
    const send = () => submit(sc, 'late-first-denied')
    harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
    const firstGate = delayReceipt()
    const first = send()
    await Promise.race([firstGate.accepted, first.then((r) => assert.fail(r.text))])
    if (denyReplay) harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
    const secondGate = delayReceipt()
    const second = send()
    try {
      await Promise.race([secondGate.accepted, second.then((r) => assert.fail(r.text))])
      firstGate.resume()
      assert.equal((await first).status, 403)
      assert.equal((await summary(sc)).totals.reservedAmount, 150)
    } finally {
      firstGate.resume()
      secondGate.resume()
      await Promise.all([first, second])
    }
    assert.equal((await second).status, denyReplay ? 403 : 202)
    const result = await summary(sc)
    assert.equal(result.totals.reservedAmount, 0)
    assert.equal(result.ledgerEntries.filter((e) => e.kind === 'release').length, denyReplay ? 2 : 0)
    assert.equal(result.ledgerEntries.filter((e) => e.kind === 'settle').length, denyReplay ? 0 : 2)
  })
}
