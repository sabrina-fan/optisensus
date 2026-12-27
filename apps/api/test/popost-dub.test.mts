import { digestOf } from '../src/popost/canonical.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCreateProjectBody } from '../src/popost/policy.ts'

test('IC-014 固定参考片默认兼容，分离须显式选择', () => {
  const create = (dub: unknown) =>
    parseCreateProjectBody({
      requestKey: 'dub',
      name: '测试',
      spec: {
        format: 'video',
        voice: { enabled: false },
        scenes: [{ heading: '片段', body: '录音', seconds: 6, audioVersionId: 'recording' }],
        dub,
      },
    }).spec
  const base = { sourceVersionId: 'reference', volume: 80, vadProfile: 'detect' }
  assert.equal(create(base).dub?.mode, 'compatible')
  assert.throws(() => create({ ...base, mode: 'separate' }))
  assert.throws(() => create({ ...base, url: 'https://invalid' }))
})

import { parsePatchPlanBody } from '../src/remake-plan/policy.ts'
test('IC-015 声音模式隔离，实录与系统旁白可同工程', () => {
  const dub = { align: true, vadProfile: 'vad' }
  const audio = {
    sound: 'dub',
    volume: 0,
    dub,
    voice: { enabled: true, profileKey: 'tts', voice: 'demo' },
    recordings: ['take', null],
  }
  assert.equal(parsePatchPlanBody({ expectedVersion: 1, audio }).audio?.sound, 'dub')
  assert.throws(() => parsePatchPlanBody({ expectedVersion: 1, audio: { ...audio, sound: 'silent' } }))
})

import { analyzeDub, type DubRequest } from '../src/popost/dub-gateway.ts'
import type { ModelGatewayApi } from '../src/platform-gateway-types.ts'
import type { ModelInvocationView, ModelAuthorizationView } from '../src/mp-005-views.ts'
import { isRecord } from '../src/mp-005-contract-base.ts'
const sample = { assetVersionId: 'video', digest: 'a'.repeat(64), mediaType: 'video/mp4' }
const segments = [
  { startMs: 250, endMs: 1120 },
  { startMs: 1050, endMs: 2880 },
]
type FixtureOrder = ModelInvocationView & {
  output: {
    segments?: typeof segments
    tracks?: {
      role: string
      artifact: { platformVersionId: string; digest: string; byteSize: number; mediaType: string }
    }[]
    url?: string
  }
}
function unexpectedCall(): never {
  return assert.fail('unexpected gateway call')
}
function fixture() {
  const calls: string[] = []
  const saved = new Map<string, FixtureOrder>()
  const auth: ModelAuthorizationView = { authorized: true, state: 'active', expiresAt: null }
  const model: ModelGatewayApi = {
    getInvocation: unexpectedCall,
    cancelInvocation: unexpectedCall,
    getUsageDetail: unexpectedCall,
    listCapabilities: async (_, { purpose = 'missing' }) => [
      {
        purpose,
        displayName: purpose,
        capabilities: [purpose],
        parameters: {},
        rateLimit: null,
        unavailableReason: null,
        profileKey: purpose,
        provider: 'volcengine-mediakit',
        modelId: 'v1',
        configVersion: 1,
        available: true,
        authorization: auth,
      },
    ],
    lookupInvocation: async (_: unknown, key: string) => {
      const order = saved.get(key)
      if (!order) throw Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND' })
      return order
    },
    submitInvocation: async (_, request) => {
      calls.push(request.purpose)
      const tool = request.input.mediaTool
      assert.ok(isRecord(tool))
      assert.ok(request.expectedModel)
      const output = {
        kind: tool.kind,
        sample: tool.sample,
        durationMs: 6000,
        ...(tool.scene
          ? {
              scene: tool.scene,
              tracks: ['background', 'voice'].map((role, i) => ({
                role,
                artifact: {
                  platformVersionId: role,
                  digest: String(i).repeat(64),
                  byteSize: 12,
                  mediaType: 'audio/wav',
                },
              })),
            }
          : { precisionMs: 10, segments }),
      }
      const invocation: FixtureOrder = {
        usageId: null,
        credentialAlias: 'test',
        providerRequestId: null,
        error: null,
        usage: null,
        stream: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        completedAt: '2026-01-01T00:00:00Z',
        ...request,
        inputDigest: digestOf(request.input),
        ...request.expectedModel,
        provider: 'volcengine-mediakit',
        invocationId: 'order',
        cancelRequested: false,
        status: 'succeeded',
        output,
      }
      saved.set(request.idempotencyKey, invocation)
      return { invocation, replayed: false }
    },
  }
  const input: DubRequest = {
    model,
    trace: 'test',
    scope: {
      ownerNamespace: 'owner',
      workspaceId: 'workspace',
      projectId: 'p',
      userId: 'u',
      workbench: 'ic',
    },
    sample,
    trackVersion: 'v1',
    durationMs: 6000,
    hasAudio: true,
    automatic: true,
    volume: 100,
    settings: {
      mode: 'compatible',
      scene: 'Audio',
      align: false,
      vadProfile: 'speech.vad',
      separationProfile: 'audio.separation',
    },
  }
  return { calls, input, auth, saved }
}
test('场景表与跨渲染复用，授权撤销阻断命中', async () => {
  for (const [mode, volume, align, automatic, hasAudio, expected] of [
    ['compatible', 100, false, false, true, ['speech.vad']],
    ['compatible', 0, false, false, true, []],
    ['separate', 0, true, false, true, []],
    ['separate', 0, true, true, true, ['speech.vad']],
    ['separate', 100, false, true, true, ['audio.separation']],
    ['separate', 100, true, true, true, ['audio.separation', 'speech.vad']],
    ['separate', 100, true, true, false, []],
  ] as const) {
    const { input, calls, auth } = fixture()
    const request = { ...input, volume, automatic, hasAudio, settings: { ...input.settings, mode, align } }
    const [result] = await Promise.all([analyzeDub(request), analyzeDub(request)])
    await analyzeDub(request)
    assert.deepEqual(calls, expected)
    if (result.vad) {
      assert.deepEqual(result.vad.segments, segments)
      assert.deepEqual(result.vad.coverage, [{ startMs: 250, endMs: 2880 }])
    }
    if (result.backgrounds.length) assert.equal(result.backgrounds[0]?.platformVersionId, 'background')
    if (expected.length) {
      auth.authorized = false
      await assert.rejects(analyzeDub(request))
    }
  }
})

import { referenceTiming, fixedSeconds } from '../src/popost/narration.ts'
test('首末边界跨镜裁剪，过长拒绝，不拉伸停顿', () => {
  assert.deepEqual(referenceTiming(0, 3, 1, segments), { rate: 1, delayMs: 250 })
  assert.deepEqual(referenceTiming(2, 2, 1, segments), { rate: 1.22754, delayMs: 0 })
  assert.deepEqual(referenceTiming(3, 2, 4, segments), { rate: 1.36, delayMs: 0 })
  assert.throws(() => fixedSeconds(2, 2.006, 1), /第 2 镜/)
})
test('换轨、跨项目与未知状态；禁止补发或静默回退', async () => {
  const { calls, input, saved } = fixture()
  await analyzeDub(input)
  await analyzeDub({ ...input, trackVersion: 'v2' })
  await analyzeDub({ ...input, scope: { ...input.scope, projectId: 'other' } })
  assert.equal(calls.length, 3)
  const order = saved.values().next().value
  assert.ok(order)
  order.status = 'unknown'
  await assert.rejects(analyzeDub(input))
  order.status = 'succeeded'
  order.output.segments = [{ startMs: 10, endMs: 6010 }]
  await assert.rejects(analyzeDub(input))
  assert.equal(calls.length, 3)
})

test('双能力先检查授权，检测不可用不先付分离费用', async () => {
  const { input, calls } = fixture()
  input.settings.mode = 'separate'
  input.settings.align = true
  input.settings.vadProfile = null
  await assert.rejects(analyzeDub(input))
  assert.deepEqual(calls, [])
})
test('口播只保留音乐与音效，缺轨、错误轨、取消和超时禁止降级', async () => {
  const { input, calls, saved } = fixture()
  input.settings.mode = 'separate'
  input.settings.scene = 'Narrate'
  await assert.rejects(analyzeDub(input), /兼容/)
  const order = saved.values().next().value
  assert.ok(order)
  assert.ok(order.output.tracks)
  const [background, voice] = order.output.tracks
  assert.ok(background && voice)
  const music = { ...background, role: 'music' }
  const sfx = {
    role: 'sfx',
    artifact: { ...background.artifact, platformVersionId: 'fx', digest: 'c'.repeat(64) },
  }
  order.output.tracks = [sfx, voice, music]
  assert.deepEqual(
    (await analyzeDub(input)).backgrounds.map((a) => a.platformVersionId),
    ['background', 'fx'],
  )
  order.output.tracks = [sfx, voice, { ...voice, role: 'music' }]
  await assert.rejects(analyzeDub(input))
  order.output.tracks = [sfx, voice, music]
  order.cancelRequested = true
  await assert.rejects(analyzeDub(input))
  input.model.lookupInvocation = async () => {
    throw new Error('timeout')
  }
  await assert.rejects(analyzeDub(input))
  assert.deepEqual(calls, ['audio.separation'])
})

import { compareDubTiming } from '../src/remake-plan/voice-audit.ts'
test('IC-015 单独标记被覆盖停顿和疑似漏检短句，不改变检测时间', () => {
  const local = {
    intervals: [
      { beginMs: 200, endMs: 1000 },
      { beginMs: 3300, endMs: 3460 },
    ],
  }
  const silence = { intervals: [{ beginMs: 1200, endMs: 1450 }] }
  const coverage = [{ startMs: 250, endMs: 2880 }]
  assert.deepEqual(compareDubTiming(coverage, local, silence), {
    coveredPauses: silence.intervals,
    possibleMisses: [local.intervals[1]],
  })
  assert.deepEqual(coverage, [{ startMs: 250, endMs: 2880 }])
})

test('查单核验输入摘要，空数组与异常回执不同，迟到结果不写回', async () => {
  const { input, calls, saved } = fixture()
  await analyzeDub(input)
  const order = saved.values().next().value
  assert.ok(order)
  order.output.segments = []
  assert.deepEqual((await analyzeDub(input)).vad?.segments, [])
  const digest = order.inputDigest
  order.inputDigest = 'f'.repeat(64)
  await assert.rejects(analyzeDub(input))
  order.inputDigest = digest
  order.output.url = 'https://invalid'
  await assert.rejects(analyzeDub(input))
  delete order.output.url
  const controller = new AbortController()
  input.model.lookupInvocation = async () => {
    controller.abort()
    return order
  }
  await assert.rejects(analyzeDub({ ...input, signal: controller.signal }))
  assert.equal(calls.length, 1)
})

import { setImmediate as flush } from 'node:timers/promises'
import type { TestContext } from 'node:test'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function asyncOrder(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const f = fixture()
  const submit = f.input.model.submitInvocation.bind(f.input.model)
  const lookup = f.input.model.lookupInvocation.bind(f.input.model)
  const keys: string[] = []
  const reads: string[] = []
  let order: ModelInvocationView
  f.input.model.lookupInvocation = (caller, key, trace) => {
    keys.push(key)
    return lookup(caller, key, trace)
  }
  f.input.model.submitInvocation = async (...args) => {
    const result = await submit(...args)
    order = result.invocation
    return { ...result, invocation: { ...order, status: 'pending', output: null } }
  }
  f.input.model.getInvocation = async (_, id) => {
    reads.push(id)
    return reads.length === 1 ? { ...order, status: 'running', output: null } : order
  }
  async function advance(ms: number) {
    await flush()
    t.mock.timers.tick(ms)
    await flush()
  }
  return { ...f, advance, keys, reads, receipt: () => order }
}

test('异步 VAD 等待 pending → running → 成功，同键共用查单且重开直接读回', async (t) => {
  const { input, calls, advance, reads, keys } = asyncOrder(t)
  const results = Promise.all([analyzeDub(input), analyzeDub({ ...input, trace: 'second' })])
  const checked = assert.doesNotReject(results)
  await advance(1000)
  await advance(1000)
  await checked
  const [a, b] = await results
  assert.deepEqual(a.vad?.segments, segments)
  assert.deepEqual(a, b)
  assert.deepEqual(await analyzeDub(input), a)
  assert.deepEqual(reads, ['order', 'order'])
  assert.deepEqual(calls, ['speech.vad'])
  assert.equal(new Set(keys).size, 1)
})

test('待处理回执先校验身份、取消和错误，不沿陌生单号继续查', async (t) => {
  const { input, advance, reads } = asyncOrder(t)
  const submit = input.model.submitInvocation.bind(input.model)
  for (const patch of [
    { inputDigest: 'f'.repeat(64) },
    { profileKey: 'another' },
    { modelId: 'other' },
    { purpose: 'audio.separation' },
    { configVersion: 2 },
    { provider: 'other' },
    { parameters: { other: true } },
    { invocationId: '' },
    { cancelRequested: true },
    { error: { code: 'FAILED', retryable: true } },
  ]) {
    input.model.submitInvocation = async (...args) => {
      const result = await submit(...args)
      return { ...result, invocation: { ...result.invocation, ...patch } }
    }
    const done = Promise.allSettled([analyzeDub({ ...input, trackVersion: JSON.stringify(patch) })])
    await advance(1000)
    await advance(1000)
    assert.equal((await done)[0]?.status, 'rejected')
    assert.deepEqual(reads, [])
  }
})

test('失败、取消、未知、中途身份不符及查单失联都不重新交费', async (t) => {
  const { input, advance, calls, receipt } = asyncOrder(t)
  const patches: (Partial<ModelInvocationView> | null)[] = [
    { status: 'failed' },
    { status: 'cancelled' },
    { status: 'unknown' },
    { status: 'interrupted' },
    { invocationId: 'other' },
    { error: { code: 'bad', retryable: false } },
    { cancelRequested: true },
    { status: 'running', inputDigest: 'd'.repeat(64) },
    null,
  ]
  for (const [i, patch] of patches.entries()) {
    let reads = 0
    input.model.getInvocation = async () => {
      reads++
      if (!patch) throw Object.assign(new Error('lost'), { code: 'MODEL_INVOCATION_NOT_FOUND', status: 404 })
      return { ...receipt(), ...patch }
    }
    const done = Promise.allSettled([analyzeDub({ ...input, trackVersion: String(i) })])
    await advance(1000)
    assert.equal(reads, 1)
    assert.equal((await done)[0]?.status, 'rejected')
    assert.equal(calls.length, i + 1)
  }
})

test('仅原键明确不存在才可提交，网络不明与提交回执丢失均停止', async (t) => {
  const { input, calls, keys } = asyncOrder(t)
  const lookup = input.model.lookupInvocation.bind(input.model)
  for (const err of [
    new Error('offline'),
    Object.assign(new Error(), { status: 503, code: 'MODEL_INVOCATION_NOT_FOUND' }),
  ]) {
    input.model.lookupInvocation = async () => {
      throw err
    }
    await assert.rejects(analyzeDub(input))
    assert.deepEqual(calls, [])
  }
  input.model.lookupInvocation = lookup
  const send = input.model.submitInvocation.bind(input.model)
  input.model.submitInvocation = async (...args) => {
    await send(...args)
    throw new Error('lost')
  }
  await assert.rejects(analyzeDub(input))
  assert.deepEqual((await analyzeDub(input)).vad?.segments, segments)
  assert.equal(new Set(keys).size, 1)
  assert.equal(calls.length, 1)
})

test('同键首位取消立即退出，其余等待方仍能提交并查回唯一原单', async (t) => {
  const { input, calls, advance, reads } = asyncOrder(t)
  const lookup = input.model.lookupInvocation.bind(input.model)
  const gate = deferred<void>()
  input.model.lookupInvocation = async (...args) => {
    await gate.promise
    return lookup(...args)
  }
  const first = new AbortController()
  const result = Promise.allSettled([analyzeDub({ ...input, signal: first.signal })])
  const second = Promise.allSettled([analyzeDub(input)])
  await flush()
  first.abort()
  await flush()
  const early = await Promise.race([result, Promise.resolve(null)])
  gate.resolve()
  await advance(1000)
  await advance(1000)
  assert.equal(early?.[0].status, 'rejected')
  assert.equal((await second)[0].status, 'fulfilled')
  assert.deepEqual(calls, ['speech.vad'])
  assert.deepEqual(reads, ['order', 'order'])
})

test('最后一个等待方退出停止轮询，不取消平台原单，迟到的查无记录不提交', async (t) => {
  const { input, calls, advance, reads, keys } = asyncOrder(t)
  const cancellations: string[] = []
  input.model.cancelInvocation = async (_, id) => {
    cancellations.push(id)
    throw new Error('unexpected cancellation')
  }
  const c = new AbortController()
  const aborted = Promise.allSettled([analyzeDub({ ...input, signal: c.signal })])
  await advance(1000)
  c.abort()
  await advance(10000)
  assert.equal(reads.length, 1)
  assert.equal((await aborted)[0].status, 'rejected')
  assert.deepEqual((await analyzeDub(input)).vad?.segments, segments)
  assert.equal(new Set(keys).size, 1)
  const gate = deferred<never>()
  input.model.lookupInvocation = () => gate.promise
  const d = new AbortController()
  const late = Promise.allSettled([analyzeDub({ ...input, signal: d.signal, trackVersion: 'new' })])
  await flush()
  d.abort()
  gate.reject(Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND', status: 404 }))
  await flush()
  assert.deepEqual(cancellations, [])
  assert.equal((await late)[0].status, 'rejected')
  assert.equal(calls.length, 1)
})

test('悬挂的查单受渲染时限约束，超时后按原键恢复，不接受迟到响应', async (t) => {
  const { input, calls, advance, keys, receipt } = asyncOrder(t)
  const late = deferred<ModelInvocationView>()
  input.model.getInvocation = () => late.promise
  const timeout = Promise.allSettled([analyzeDub(input)])
  await advance(1000)
  await advance(114000)
  const observed = await Promise.race([timeout, Promise.resolve(null)])
  late.resolve(receipt())
  await flush()
  assert.equal(observed?.[0].status, 'rejected')
  const reason: unknown = observed[0].reason
  assert.ok(reason instanceof Error && 'code' in reason)
  assert.equal(reason.code, 'POPOST_TIMEOUT')
  assert.deepEqual((await analyzeDub(input)).vad?.segments, segments)
  assert.equal(new Set(keys).size, 1)
  assert.equal(calls.length, 1)
})

test('同一订单两份渲染期限独立，短期限不取消较长等待，已过期不查不发', async (t) => {
  const { input, advance, reads, keys, calls } = asyncOrder(t)
  await assert.rejects(analyzeDub({ ...input, deadline: Date.now() }), { code: 'POPOST_TIMEOUT' })
  assert.deepEqual(keys, [])
  const first = assert.rejects(analyzeDub({ ...input, deadline: Date.now() + 150 }), {
    code: 'POPOST_TIMEOUT',
  })
  const other = analyzeDub({ ...input, deadline: Date.now() + 3000 })
  await advance(100)
  await advance(50)
  await first
  await advance(1000)
  assert.deepEqual((await other).vad?.segments, segments)
  assert.deepEqual(reads, ['order', 'order'])
  assert.deepEqual(calls, ['speech.vad'])
})

test('分离与 VAD 共用渲染剩余预算，持续 running 不重提，按原键查回', async (t) => {
  const { input, advance, receipt, keys, calls } = asyncOrder(t)
  input.settings = { ...input.settings, mode: 'separate', align: true }
  const pending = assert.rejects(analyzeDub({ ...input, deadline: Date.now() + 350 }), {
    code: 'POPOST_TIMEOUT',
  })
  await advance(100)
  await advance(200)
  await advance(50)
  await pending
  assert.deepEqual(calls, ['audio.separation', 'speech.vad'])
  const completed = await analyzeDub(input)
  assert.deepEqual(completed.vad?.segments, segments)
  assert.equal(completed.backgrounds[0]?.platformVersionId, 'background')
  assert.equal(new Set(keys).size, 2)
  assert.equal(calls.length, 2)
  let polls = 0
  input.settings.mode = 'compatible'
  input.model.getInvocation = async () => {
    polls++
    return { ...receipt(), status: 'running', output: null }
  }
  const forever = assert.rejects(analyzeDub({ ...input, trackVersion: 'another' }), {
    code: 'POPOST_TIMEOUT',
  })
  for (let i = 0; i < 115; i++) await advance(1000)
  await forever
  assert.ok(polls > 1 && polls < 115)
  const count = polls
  await advance(5000)
  assert.equal(polls, count)
  assert.equal(calls.length, 3)
})

test('按原键恢复运行中订单，查到身份冲突不追单、绝不发送', async (t) => {
  const { input, advance, receipt, calls } = asyncOrder(t)
  const first = analyzeDub(input)
  await advance(100)
  await advance(200)
  await first
  input.model.lookupInvocation = async () => ({ ...receipt(), status: 'running', output: null })
  let count = 0
  input.model.getInvocation = async () => {
    count++
    return { ...receipt(), status: 'pending', output: null, invocationId: 'stranger' }
  }
  const stopped = assert.rejects(analyzeDub(input))
  await advance(1000)
  await stopped
  assert.equal(count, 1)
  assert.equal(calls.length, 1)
})
