import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { pair } from './qa-realtime-pair-runtime.mts'
import type { Session } from './qa-realtime-pair-contract.mts'

type Pair = Awaited<ReturnType<typeof pair>>
function audio(sequence: number) {
  return {
    type: 'audio',
    sequence,
    segmentKey: 'part-' + sequence,
    startMs: (sequence - 1) * 100,
    durationMs: 100,
    data: Buffer.alloc(3200, sequence).toString('base64'),
  }
}
function range(count: number, reason: string) {
  return [{ firstSequence: 1, lastSequence: count, startMs: 0, endMs: count * 100, reason }]
}
async function open(api: Pair, s: Session) {
  const client = api.connect(s)
  const ready = await client.next('ready')
  assert.partialDeepStrictEqual(ready, {
    transcriptionId: s.transcriptionId,
    status: 'streaming',
    realtimeTranscription: { usageId: s.usageId },
  })
  client.send(audio(1))
  assert.partialDeepStrictEqual(await client.next('ack'), { sequence: 1, replayed: false })
  assert.equal((await client.next('partial')).text, '合成')
  return client
}
async function resume(api: Pair, s: Session) {
  const client = await open(api, s)
  await client.close()
  let saved = await api.read(s)
  for (let i = 0; i < 30 && saved.status === 'streaming'; i++) {
    await delay(25)
    saved = await api.read(s)
  }
  assert.equal(saved.status, 'disconnected')
  assert.deepEqual(saved.unconfirmedRanges, range(1, 'client_disconnected'))
  const resumed = api.connect(s)
  assert.partialDeepStrictEqual(await resumed.next('ready'), {
    status: 'streaming',
    realtimeTranscription: { unconfirmedRanges: range(1, 'unconfirmed') },
  })
  resumed.send(audio(1))
  assert.partialDeepStrictEqual(await resumed.next('ack'), { sequence: 1, replayed: true })
  resumed.send(audio(2))
  assert.partialDeepStrictEqual(await resumed.next('ack'), { sequence: 2, replayed: false })
  assert.equal((await resumed.next('replace')).text, '合成末')
  return resumed
}
async function finish(api: Pair, s: Session) {
  const client = await resume(api, s)
  client.send({ type: 'end' })
  const final = await client.next('final')
  assert.partialDeepStrictEqual(final, { text: '合成末词。', startMs: null, endMs: 190 })
  assert.partialDeepStrictEqual(await client.next('receipt'), {
    usageId: s.usageId,
    receipt: { finalPackage: true, providerRequestId: 'pair-receipt' },
  })
  const end = await client.next('end')
  await client.verifyEnd()
  const saved = await api.read(s)
  assert.deepEqual(end.realtimeTranscription, saved)
  assert.equal(saved.status, 'succeeded')
  assert.equal(saved.text, '合成末词。')
  assert.equal(saved.finals.length, 1)
  assert.deepEqual(saved.unconfirmedRanges, range(2, 'unconfirmed'))
  assert.deepEqual(saved.usage, { inputTokens: 12, outputTokens: 34, totalTokens: 46 })
  assert.deepEqual(await api.create('pair', 200), saved)
  assert.deepEqual((await api.connect(saved).next('snapshot')).realtimeTranscription, saved)
  assert.deepEqual(api.orders, [
    { id: s.modelInvocationId, audio: [Buffer.alloc(3200, 1), Buffer.alloc(3200, 2)] },
  ])
}
async function cancel(api: Pair) {
  const s = await api.create('cancel', 201)
  const client = await open(api, s)
  const cancelled = await api.cancel(s)
  assert.equal(cancelled.status, 'cancelled')
  assert.deepEqual(cancelled.unconfirmedRanges, range(1, 'cancelled'))
  assert.equal((await client.next('cancelled')).status, 'cancelled')
  assert.deepEqual(await api.cancel(s), cancelled)
  assert.deepEqual(await api.read(s), cancelled)
  const detail = await api.usage(s)
  assert.equal(detail.receipts.length, 1)
  assert.equal(detail.receipts[0]?.outcome, 'cancelled')
  assert.equal(api.orders.length, 2)
}
// 业务仓的 MP-006-R 契约探针。流由中台提供，业务 API 尚未开放实时入口。
test('MP-006-R 双仓实时转写', { timeout: 120000 }, async (t) => {
  const api = await pair(t)
  const s = await api.create('pair', 201)
  await t.test('签名创建、同键回读，错主体无法查单、重放、取消或开流', async () => {
    assert.equal(s.status, 'created')
    assert.deepEqual(await api.create('pair', 200), s)
    await api.denied(s, 'pair')
    assert.equal(api.orders.length, 0)
  })
  await t.test('断线恢复不重发，缺起点的重复终包只记一稿并保留未确认区间', () => finish(api, s))
  await t.test('业务客户端回读终态用量，费用未知', async () => {
    const usage = await api.usage(s)
    assert.partialDeepStrictEqual(usage, {
      state: 'unknown',
      subjectId: s.modelInvocationId,
      usageId: s.usageId,
      quantity: 0,
    })
    assert.equal(usage.receipts.length, 1)
    assert.equal(usage.receipts[0]?.outcome, 'succeeded')
    assert.equal(usage.totals.find((row) => row.unit === 'total_tokens')?.measured, 46)
    assert.partialDeepStrictEqual(
      usage.totals.find((row) => row.unit === 'provider_fee_micros'),
      { measured: null, unknownCount: 1 },
    )
  })
  await t.test('取消正在转写的会话并重查', () => cancel(api))
  await t.test('撤销模型授权后拒绝新会话且无新增上游连接', async () => {
    await api.revoke()
    assert.equal(api.orders.length, 2)
  })
})
