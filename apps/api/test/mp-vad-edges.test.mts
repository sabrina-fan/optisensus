import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { analyzeDub, type DubRequest } from '../src/popost/dub-gateway.ts'
import { decode } from './mp-vad-mix-fixture.mts'
import { verifyBed, locate, rms, windowOf } from './mp-vad-mix-signal.mts'
import { edges, type Edges } from './support/mp-vad-edges-loop.mts'
import { receipt, type Window } from './support/mp-vad-edges-vendor.mts'
import { musicOnly, score } from './support/mp-vad-source.mts'
import type { SummaryView } from './support/usage-http-harness.mts'

const spans = (windows: readonly Window[]) => windows.map(([startMs, endMs]) => ({ startMs, endMs }))

async function verifyUsage(e: Edges, req: DubRequest, id: string, task: string) {
  const inv = await req.model.getInvocation(e.caller, id, randomUUID())
  assert.equal(inv.status, 'succeeded')
  assert.equal(inv.usage?.audioMs, 6000)
  assert.ok(inv.usageId)
  const usage = await req.model.getUsageDetail(e.caller, inv.usageId, randomUUID())
  assert.equal(usage.state, 'unknown')
  assert.equal(usage.receipts.length, 1)
  assert.equal(usage.receipts[0]?.providerRequestId, task)
  assert.equal(usage.receipts[0]?.outcome, 'succeeded')
  assert.ok(
    usage.receipts[0]?.meters.some(
      (m) => m.unit === 'provider_fee_micros' && m.source === 'unknown' && m.quantity === null,
    ),
  )
  return inv.usageId
}

async function check(e: Edges, path: string, windows: Window[], coverage = windows) {
  const req = await e.request(path)
  const job = e.vendor.register(req.sample.digest, receipt(windows))
  const { audit, bed, mix } = await e.render(req)
  assert.equal(audit.precisionMs, 10)
  assert.deepEqual(audit.unsupported, ['minSpeechMs', 'minSilenceMs', 'paddingMs'])
  assert.deepEqual(audit.segments, spans(windows))
  assert.deepEqual(audit.coverage, spans(coverage))
  assert.equal(audit.source.trackVersion, req.trackVersion)
  assert.deepEqual((await analyzeDub(req)).vad, audit)
  verifyBed(
    decode(path),
    bed,
    coverage.map(([a, b]) => [a, b]),
    false,
  )
  const marker = locate(
    decode(e.room.marker),
    mix.map((v, i) => v - bed[i]!),
    0,
  )
  assert.equal(marker.atMs, 0)
  assert.ok(marker.correlation > 0.99)
  assert.equal(job.posts, 1)
  assert.ok(job.polls >= 2)
  return verifyUsage(e, req, audit.source.invocationId, job.id)
}

// Gates describe synthetic audio; provider replies are scripted independently in seconds.
// No transcript is provided to the business layer, including the non-empty VAD cases.
const short: Window[] = [
  [50, 200],
  [440, 600],
  [850, 1020],
  [1280, 1460],
]
const unpadded: Window[] = [
  [2000, 2160],
  [3000, 3160],
  [4000, 4160],
]
const padded: Window[] = [
  [1950, 2210],
  [2940, 3220],
  [3930, 4230],
]

function boundaryClip(e: Edges) {
  const gates = [...short, ...unpadded]
    .map(([a, b]) => 'between(n,' + a * 48 + ',' + (b * 48 - 1) + ')')
    .join('+')
  // Synthetic voiced bursts with a varying fundamental and two formant bands.
  const phase = '(2*PI*145*t+0.6*sin(2*PI*4*t))'
  const vowel = '0.23*sin(' + phase + ')+0.095*sin(5*' + phase + ')+0.05*sin(8*' + phase + ')'
  const path = e.room.generate('bursts', "aevalsrc='(" + gates + ')*(' + vowel + ")':s=48000")
  const pcm = decode(path)
  for (const [a, b] of [...short, ...unpadded]) {
    assert.ok(rms(windowOf(pcm, a, b)) > 0.15)
    assert.equal(rms(windowOf(pcm, a - 1, a)), 0)
    assert.equal(rms(windowOf(pcm, b, b + 1)), 0)
  }
  for (const [from, to] of [
    [200, 440],
    [600, 850],
    [1020, 1280],
  ] as const)
    assert.equal(rms(windowOf(pcm, from, to)), 0)
  return path
}

async function accepted(t: TestContext, e: Edges) {
  const ids: string[] = []
  const cases = [
    ['静音', e.room.generate('silence', 'anullsrc=r=48000:cl=mono')],
    ['44.1 kHz 粉噪', e.room.generate('noise', 'anoisesrc=r=44100:color=pink:seed=928:amplitude=0.2')],
    ['纯伴奏', musicOnly(e.room)],
  ] as const
  for (const [name, path] of cases)
    await t.test(name + '：成功空区间保留底轨', async () => {
      assert.equal(rms(decode(path)) === 0, name === '静音')
      ids.push(await check(e, path, []))
    })
  await t.test('150/160/170 ms 短段、240/250/260 ms 停顿及 50/60/70 ms 补边不二次处理', async () => {
    ids.push(await check(e, boundaryClip(e), [...short, ...padded]))
  })
  await t.test('文字为空且有声，叠乐重叠区间保留原始顺序，混音仅取并集', async () => {
    const localVoice = fileURLToPath(new URL('../../../.cache/real-vad/voice.aiff', import.meta.url))
    const archived = existsSync(localVoice)
    t.diagnostic(archived ? '使用摘要锁定的合成语音与原创伴奏' : '使用合成脉冲与原创伴奏')
    const sample = score(e.room, archived ? localVoice : undefined)
    ids.push(
      await check(
        e,
        sample.source,
        [
          [100, 890],
          [820, 1630],
          [3110, 4700],
        ],
        [
          [100, 1630],
          [3110, 4700],
        ],
      ),
    )
  })
  return ids
}

async function interrupted(e: Edges, stop: '取消' | '超时') {
  const path = e.room.generate(
    'held-' + stop,
    'sine=frequency=' + (stop === '取消' ? 333 : 339) + ':sample_rate=48000',
  )
  const req = await e.request(path)
  const job = e.vendor.register(req.sample.digest, receipt([[60, 220]]), true)
  const controller = new AbortController()
  const deadline = Date.now() + (stop === '取消' ? 15000 : 4500)
  const rejected = assert.rejects(
    analyzeDub({ ...req, deadline, signal: controller.signal }),
    stop === '取消' ? { name: 'AbortError' } : { code: 'POPOST_TIMEOUT' },
  )
  try {
    await Promise.race([job.queried.promise, rejected.then(() => assert.fail('未观察到 running 后查单'))])
    if (stop === '取消') controller.abort()
    await rejected
  } finally {
    job.release.resolve()
  }
  const [a, b] = await Promise.all([analyzeDub(req), analyzeDub({ ...req, trace: randomUUID() })])
  assert.ok(a.vad)
  assert.deepEqual(a.vad.segments, spans([[60, 220]]))
  assert.deepEqual(b, a)
  assert.deepEqual(await analyzeDub(req), a)
  assert.equal(job.posts, 1)
  return verifyUsage(e, req, a.vad.source.invocationId, job.id)
}

async function recoverLookup(e: Edges, fault: 'wrong-id' | 'disconnect') {
  const path = e.room.generate(
    fault,
    'sine=frequency=' + (fault === 'wrong-id' ? 621 : 622) + ':sample_rate=48000',
  )
  const req = await e.request(path)
  const job = e.vendor.register(req.sample.digest, fault)
  // The original order remains queryable. Neither error establishes a terminal outcome.
  await assert.rejects(analyzeDub({ ...req, deadline: Date.now() + 4500 }), { code: 'POPOST_TIMEOUT' })
  assert.ok(job.polls >= 2)
  const before = job.polls
  job.result = receipt([[80, 240]])
  const { vad } = await analyzeDub({ ...req, deadline: Date.now() + 15000 })
  assert.ok(vad)
  assert.deepEqual(vad.segments, spans([[80, 240]]))
  assert.ok(job.polls > before)
  assert.equal(job.posts, 1)
  return verifyUsage(e, req, vad.source.invocationId, job.id)
}

async function rejectedCases(t: TestContext, e: Edges) {
  const failures = [
    ['供应商失败', null],
    ['越界', receipt([[200, 6010]])],
    ['精度违规', receipt([[50, 211]])],
    ['数量不符', { ...receipt([]), segment_count: 1 }],
    [
      '时序倒置',
      receipt([
        [200, 300],
        [10, 90],
      ]),
    ],
    ['已收单但提交响应丢失', 'lost'],
  ] as const
  for (const [i, [label, output]] of failures.entries())
    await t.test(label + '：拒绝且原键不补交', async () => {
      const req = await e.request(
        e.room.generate('bad-' + i, 'sine=frequency=' + (510 + i) + ':sample_rate=48000'),
      )
      const job = e.vendor.register(req.sample.digest, output)
      await assert.rejects(analyzeDub({ ...req, deadline: Date.now() + 14000 }), {
        code: 'POPOST_MEDIA_INVALID',
      })
      if (output === 'lost') await e.r.restart()
      await assert.rejects(analyzeDub({ ...req, deadline: Date.now() + 14000 }), {
        code: 'POPOST_MEDIA_INVALID',
      })
      assert.equal(job.posts, 1)
      if (output === 'lost') assert.equal(job.polls, 0)
      else assert.ok(job.polls >= 2)
    })
}

async function ledger(t: TestContext, e: Edges, ids: string[]) {
  const { r, vendor } = e
  const res = await r.ctx.client.request(
    '/v1/workbench/workspaces/' + r.group.workspaceId + '/workbenches/ic/usage/summary',
    { cookie: r.group.account.cookie },
  )
  assert.equal(res.status, 200)
  const view = res.body as SummaryView
  assert.deepEqual(vendor.errors, [])
  assert.equal(new Set(ids).size, 9)
  for (const id of ids) assert.equal(view.reservations.filter((x) => x.usageId === id).length, 1)
  assert.equal(view.reservations.length, vendor.tasks.size)
  assert.equal(view.ledgerEntries.filter((x) => x.kind === 'reserve').length, vendor.tasks.size)
  assert.equal(view.totals.settledAmount, 0)
  const used = view.reservations.flatMap((x) => (x.usageId ? [x.usageId] : []))
  assert.equal(new Set(used).size, vendor.tasks.size)
  t.diagnostic(
    JSON.stringify({
      tasks: vendor.tasks.size,
      reservations: view.reservations.length,
      usageIds: used.length,
      settled: view.totals.settledAmount,
      receipts: ids.length,
    }),
  )
}

test('MP-VAD 业务与本机中台音频边界回环', { timeout: 230000 }, async (t) => {
  const e = await edges(t)
  const ids = await accepted(t, e)
  for (const stop of ['取消', '超时'] as const)
    await t.test(stop + '后迟到回执按原键恢复，并发重试仅一笔用量', async () => {
      ids.push(await interrupted(e, stop))
    })
  for (const [label, fault] of [
    ['查单任务号不匹配', 'wrong-id'],
    ['受理后查单断连', 'disconnect'],
  ] as const)
    await t.test(label + '：超时后按原单恢复', async () => {
      ids.push(await recoverLookup(e, fault))
    })
  await rejectedCases(t, e)
  await ledger(t, e, ids)
})
