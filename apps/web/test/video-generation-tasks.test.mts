import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyVideoCollectFailure,
  applyVideoCollectResult,
  applyVideoSubmitFailure,
  applyVideoSubmitResult,
  createSubmittingTask,
  newVideoIdempotencyKey,
  needsOriginalOrder,
  identifyOriginalProvider,
  parseVideoTasks,
  pollingVideoTasks,
  recoverableVideoTasks,
  retryVideoTask,
  serializeVideoTasks,
  videoTasksStorageKey,
} from '../lib/video-generation-tasks.ts'
import type { VideoTaskRecord } from '../lib/video-generation-types.ts'
import {
  fullPolicy,
  invocation,
  submitResult,
  validRequestBody,
} from './support/video-generation-fixtures.mts'

function createdTask(): VideoTaskRecord {
  const policy = fullPolicy()
  return createSubmittingTask({
    request: validRequestBody(policy, 'vid-task-1'),
    profileDisplayName: policy.profile.displayName,
    now: '2026-12-24T00:00:00.000Z',
    id: 'task-1',
  })
}

function pendingOf(task: VideoTaskRecord): VideoTaskRecord {
  return applyVideoSubmitResult(
    task,
    submitResult({
      invocation: invocation({ status: 'pending', error: null, usage: null, completedAt: null }),
      generation: null,
      registered: [],
    }),
    '2026-12-24T00:00:01.000Z',
  )
}

function failedOf(task: VideoTaskRecord): VideoTaskRecord {
  return applyVideoSubmitResult(
    task,
    submitResult({
      invocation: invocation({
        status: 'failed',
        error: { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false },
      }),
      generation: null,
      registered: [],
    }),
    '2026-12-24T00:00:03.000Z',
  )
}

test('任务记录在提交、待查单与完成之间转换并暴露可恢复与待查单集合', () => {
  const policy = fullPolicy()
  const created = createdTask()
  assert.equal(created.status, 'submitting')
  assert.equal(created.idempotencyKey, 'vid-task-1')
  assert.equal(created.profileDisplayName, policy.profile.displayName)
  assert.deepEqual(
    recoverableVideoTasks([created]).map((task) => task.id),
    ['task-1'],
  )

  const pending = pendingOf(created)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.invocation?.invocationId, 'inv_1')
  assert.deepEqual(
    pollingVideoTasks([pending]).map((task) => task.id),
    ['task-1'],
  )
  assert.equal(recoverableVideoTasks([pending]).length, 0)

  const collected = applyVideoCollectResult(
    pending,
    {
      invocation: invocation(),
      generation: submitResult().generation,
      registered: submitResult().registered,
    },
    '2026-12-24T00:00:02.000Z',
  )
  assert.equal(collected.status, 'succeeded')
  assert.equal(collected.registered[0]?.version.versionId, 'av_sim_abc')
  assert.deepEqual(pollingVideoTasks([collected]), [])
})

test('任务记录保留失败用量并区分可恢复失败、确定性失败与查单结果', () => {
  const created = createdTask()
  const failed = failedOf(created)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.invocation?.usage?.providerFeeMicros, 80)
  assert.deepEqual(failed.error, {
    code: 'MODEL_GENERATION_OUTPUT_INVALID',
    message: '模型生成结果无效，未归档产物',
  })

  const recoverable = applyVideoSubmitFailure(
    created,
    { code: 'PLATFORM_UNAVAILABLE', message: '中台服务不可用，请稍后重试', status: 503 },
    '2026-12-24T00:00:04.000Z',
  )
  assert.equal(recoverable.status, 'recovering')
  assert.deepEqual(
    recoverableVideoTasks([recoverable]).map((task) => task.id),
    ['task-1'],
  )

  const definitive = applyVideoSubmitFailure(
    created,
    {
      code: 'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
      message: '模型不支持该生成参数组合',
      status: 422,
    },
    '2026-12-24T00:00:05.000Z',
  )
  assert.equal(definitive.status, 'failed')

  const pending = pendingOf(created)
  const collectFailed = applyVideoCollectFailure(
    pending,
    { code: 'PLATFORM_UNAVAILABLE', message: '暂时不可用', status: 503 },
    '2026-12-24T00:00:06.000Z',
  )
  assert.equal(collectFailed.status, 'pending')
  const collectMissing = applyVideoCollectFailure(
    pending,
    { code: 'MODEL_INVOCATION_NOT_FOUND', message: '模型调用不存在', status: 404 },
    '2026-12-24T00:00:07.000Z',
  )
  assert.equal(collectMissing.status, 'failed')
})

test('失败任务以新幂等键重试且持久化解析拒绝被篡改的任务', () => {
  const created = createdTask()
  const pending = pendingOf(created)
  const collected = applyVideoCollectResult(
    pending,
    {
      invocation: invocation(),
      generation: submitResult().generation,
      registered: submitResult().registered,
    },
    '2026-12-24T00:00:02.000Z',
  )
  const recoverable = applyVideoSubmitFailure(
    created,
    { code: 'PLATFORM_UNAVAILABLE', message: '暂时不可用', status: 503 },
    '2026-12-24T00:00:04.000Z',
  )
  const failed = failedOf(created)
  const retried = retryVideoTask(failed, '2026-12-24T00:00:08.000Z', 'vid-task-2', 'task-2')
  assert.equal(retried.status, 'submitting')
  assert.equal(retried.invocation, null)
  assert.equal(retried.idempotencyKey, 'vid-task-2')
  assert.equal(retried.request.profileKey, 'video-ic')
  assert.equal(retried.request.parameters.prompt, '合成海边日落镜头')
  assert.notEqual(newVideoIdempotencyKey(), newVideoIdempotencyKey())
  assert.match(newVideoIdempotencyKey(), /^vid-[0-9a-f-]{36}$/u)
  assert.equal(videoTasksStorageKey('ws_a', 'prj_b'), 'optisensus.ic.video.tasks.v1:ws_a:prj_b')

  const serialized = serializeVideoTasks([collected, recoverable, failed])
  assert.deepEqual(parseVideoTasks(serialized), [collected, recoverable, failed])
  assert.deepEqual(parseVideoTasks('not-json'), [])
  assert.deepEqual(parseVideoTasks('{"tasks":[]}'), [])

  const tampered = JSON.parse(serialized) as unknown[]
  const broken = tampered[0] as Record<string, unknown>
  broken.idempotencyKey = 'vid-other'
  assert.deepEqual(parseVideoTasks(JSON.stringify(tampered)), [recoverable, failed])
})

test('任务解析拒绝缺失字段或非法调用状态的记录', () => {
  const base: VideoTaskRecord = {
    id: 'task-parse',
    idempotencyKey: 'vid-parse',
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
    status: 'failed',
    profileDisplayName: '合成视频',
    request: {
      purpose: 'media.generate',
      profileKey: 'video-ic',
      idempotencyKey: 'vid-parse',
      parameters: { prompt: '合成' },
      kind: 'video',
      count: 1,
    },
    replayed: false,
    invocation: null,
    generation: null,
    registered: [],
    error: { code: 'MODEL_INVALID_PARAMETERS', message: '模型参数不合法' },
  }
  assert.equal(parseVideoTasks(serializeVideoTasks([base])).length, 1)
  const corrupt = JSON.parse(serializeVideoTasks([base])) as Record<string, unknown>[]
  corrupt[0]!.invocation = { invocationId: 'missing-fields' }
  assert.deepEqual(parseVideoTasks(JSON.stringify(corrupt)), [])
  corrupt[0]!.invocation = null
  corrupt[0]!.status = 'unknown-status'
  assert.deepEqual(parseVideoTasks(JSON.stringify(corrupt)), [])
})

test('视频账单只从当前登录主体读取，浏览器任务缓存不保存费用', () => {
  const task = createdTask()
  const fee = {
    source: 'admin' as const,
    priceVersion: 'private-version',
    estimate: 500000,
    gross: null,
    refunded: 0,
    net: null,
    review: 'cost_pending',
  }
  const data = serializeVideoTasks([{ ...task, fee }])
  assert.ok(!data.includes('private-version'))
  assert.deepEqual(parseVideoTasks(data), [task])
})

test('OPT-JIMENG 登录与未知结果保留原单，不进入失败重提', () => {
  const task = createdTask()
  const pending = applyVideoSubmitResult(
    task,
    submitResult({
      invocation: invocation({
        provider: 'jimeng',
        status: 'pending',
        error: { code: 'JIMENG_NEED_LOGIN', retryable: false },
      }),
    }),
    task.updatedAt,
  )
  assert.match(pending.error?.message ?? '', /等待本机重新登录/u)
  const unknown = applyVideoCollectResult(
    pending,
    submitResult({ invocation: invocation({ provider: 'jimeng', status: 'unknown', error: null }) }),
    task.updatedAt,
  )
  assert.match(unknown.error?.message ?? '', /人工确认/u)
  assert.equal(unknown.status, 'pending')
  assert.deepEqual(recoverableVideoTasks([unknown]), [])
  assert.throws(() => retryVideoTask(unknown, task.updatedAt))
})

test('OPT-JIMENG 提交前原模型身份可重开，丢回执时禁止新键，明确拒绝后可重试', () => {
  const task = createdTask()
  task.provider = 'jimeng'
  task.request.expectedModel = { modelId: 'seedance2.0mini', configVersion: 2 }
  const [saved] = parseVideoTasks(serializeVideoTasks([task]))
  assert.deepEqual(saved, task)
  assert.equal(needsOriginalOrder(saved!), true)
  const failed = (status: number) =>
    applyVideoSubmitFailure(
      saved!,
      { status, code: 'VIDEO_RESPONSE_INVALID', message: '合成' },
      task.createdAt,
    )
  for (const status of [0, 200, 503]) {
    const recovered = parseVideoTasks(serializeVideoTasks([failed(status)]))[0]!
    assert.equal(needsOriginalOrder(recovered), true)
    assert.throws(() => retryVideoTask(recovered, task.createdAt), /请查询原单/u)
  }
  assert.equal(needsOriginalOrder(failed(422)), false)
  assert.equal(retryVideoTask(failed(422), task.createdAt).provider, 'jimeng')
})

test('OPT-JIMENG 旧缓存只按同一已发布档案和原版本识别，切换模型不能解除保护', () => {
  const task = createdTask()
  const policy = fullPolicy()
  const local = { ...policy.profile, provider: 'jimeng', modelId: 'seedance2.0mini' }
  task.request.expectedModel = { modelId: local.modelId, configVersion: local.configVersion }
  const pinned = identifyOriginalProvider(task, [local])
  assert.equal(needsOriginalOrder(pinned), true)
  assert.equal(needsOriginalOrder(identifyOriginalProvider(pinned, [policy.profile])), true)
  assert.equal(
    identifyOriginalProvider(task, [{ ...local, configVersion: local.configVersion + 1 }]).provider,
    undefined,
  )
})
