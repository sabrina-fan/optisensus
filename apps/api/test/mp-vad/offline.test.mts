import { deferred } from '../support/worker-platform-proxy.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareDub, soundtrack } from '../../src/popost/dub-media.ts'
import { audioCase, gain, decode } from './audio.mts'
import { compareDubTiming } from '../../src/remake-plan/voice-audit.ts'
import { orderFor, settings } from './order.mts'
import { analyzeDub } from '../../src/popost/dub-gateway.ts'
import { setImmediate } from 'node:timers/promises'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'

test('MP-VAD 六秒兼容混音在四个原始毫秒切点两侧保留正确增益', async (t) => {
  const { input, source, original } = await audioCase(t, 'sine=frequency=1000')
  const path = await soundtrack(
    input,
    [source],
    100,
    [
      { startMs: 100, endMs: 1628 },
      { startMs: 3108, endMs: 4700 },
    ],
    6,
  )
  const mixed = decode(input, path)
  assert.equal(mixed.length, 6 * 48000)
  // 各取完整 1 ms 周期，跳过切点所在帧，区分 1628/3108 与 1630/3110。
  for (const [at, before, after] of [
    [100, 0.75, 0.035],
    [1628, 0.035, 0.75],
    [3108, 0.75, 0.035],
    [4700, 0.035, 0.75],
  ] as const) {
    gain(original, mixed, at - 1, at, before)
    gain(original, mixed, at + 1, at + 2, after)
  }
})

for (const [name, filter] of [
  ['纯音乐和弦', "aevalsrc='0.15*(sin(2*PI*220*t)+sin(2*PI*330*t)+sin(2*PI*440*t))':s=48000"],
  ['固定种子噪声', 'anoisesrc=seed=81:amplitude=0.25:r=48000'],
  ['静音', 'anullsrc=r=48000:cl=stereo'],
] as const) {
  test(`MP-VAD ${name}有音轨，成功空区间保留完整六秒原声`, async (t) => {
    const { input, original, version } = await audioCase(t, filter)
    assert.equal(original.length, 288000)
    assert.equal(
      original.some((x) => x !== 0),
      name !== '静音',
    )
    const order = orderFor(version.sha256, [])
    input.speech.dubGateway = () => ({ model: order.model, trace: 'offline' })
    const { bed, audit } = await prepareDub(input, settings)
    assert.ok(bed && audit.hasAudio)
    assert.deepEqual(audit.vad?.coverage, [])
    assert.equal(order.submissions.length, 1)
    assert.deepEqual(decode(input, bed), original)
  })
}

test('MP-VAD 无转写叠乐，短段、相接与重叠区间不吞掉 240/250/260 ms 真停顿', async (t) => {
  // 持续背景音上叠加合成谐波脉冲。由独立 VAD 回执给出边界，未提供任何文字。
  const pulses = 'between(t,0.05,0.2)+between(t,0.44,0.6)+between(t,0.85,1.02)+between(t,1.28,1.5)'
  const { input, version, original } = await audioCase(
    t,
    `aevalsrc='0.1*sin(2*PI*440*t)+(${pulses})*(0.2*sin(2*PI*180*t)+0.1*sin(2*PI*360*t))':s=48000`,
  )
  const raw = [
    { startMs: 50, endMs: 200 },
    { startMs: 440, endMs: 600 },
    { startMs: 850, endMs: 1020 },
    { startMs: 1280, endMs: 1340 },
    { startMs: 1340, endMs: 1410 },
    { startMs: 1390, endMs: 1440 },
    { startMs: 1440, endMs: 1500 },
  ]
  const order = orderFor(version.sha256, raw)
  input.speech.dubGateway = () => ({ model: order.model, trace: 'offline' })
  const { bed, audit } = await prepareDub(input, settings)
  assert.ok(bed && audit.vad)
  assert.deepEqual(audit.vad.segments, raw)
  assert.deepEqual(audit.vad.coverage, [...raw.slice(0, 3), { startMs: 1280, endMs: 1500 }])
  const intervals = [
    { beginMs: 200, endMs: 440 },
    { beginMs: 600, endMs: 850 },
    { beginMs: 1020, endMs: 1280 },
  ]
  assert.deepEqual(compareDubTiming(audit.vad.coverage, null, { intervals }).coveredPauses, [])
  const mixed = decode(input, bed)
  for (const { beginMs, endMs } of intervals) gain(original, mixed, beginMs + 1, endMs, 0.75)
  for (const { startMs, endMs } of raw) gain(original, mixed, startMs + 1, endMs, 0.035)
})

for (const stop of ['取消', '超时'] as const) {
  test(`MP-VAD 受理后提交回执挂起，${stop}后原键恢复，迟到与重复成功回执不再送单`, async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
    const delivery = deferred()
    const order = orderFor('a'.repeat(64), [{ startMs: 100, endMs: 260 }], delivery.promise)
    const request = {
      model: order.model,
      sample: order.sample,
      trace: 'original',
      trackVersion: 'source:a:0',
      settings,
      scope: {
        ownerNamespace: 'owner',
        workspaceId: 'workspace',
        projectId: 'project',
        userId: 'user',
        workbench: 'ic' as const,
      },
      hasAudio: true,
      volume: 100,
      automatic: false,
      durationMs: 6000,
    }
    const controller = new AbortController()
    const pending = analyzeDub({ ...request, signal: controller.signal, deadline: 1100 })
    const rejected = assert.rejects(
      pending,
      stop === '取消' ? { name: 'AbortError' } : { code: 'POPOST_TIMEOUT' },
    )
    await Promise.race([order.accepted, rejected.then(() => assert.fail('未受理即失败'))])
    if (stop === '取消') controller.abort()
    else t.mock.timers.tick(100)
    await rejected
    const recovered = await analyzeDub({ ...request, trace: 'recovery' })
    assert.equal(recovered.vad?.source.invocationId, 'vad-1')
    assert.deepEqual(recovered.vad?.segments, [{ startMs: 100, endMs: 260 }])
    delivery.resolve()
    await setImmediate()
    assert.deepEqual(await analyzeDub({ ...request, trace: 'repeat' }), recovered)
    assert.equal(order.submissions.length, 1)
    assert.deepEqual(order.cancellations, [])
  })
}
