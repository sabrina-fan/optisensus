import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectScriptVideoStore } from '../src/script-video/store.ts'
import { videoBudget, videoPrice } from './support/ic-video-price.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { seedDirectVideo } from './support/qa-icsv-workflow.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import { confirmVideos } from './support/script-video-http-videos.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  type ScriptDetail,
  type ScriptTaskView,
  type ScriptVideoTarget,
} from './support/script-video-http-flow.mts'

// 只插入隔离库合成记录。同一毫秒、逆序 ID 和逆序写入，避免依赖随机碰撞。
async function seedTiedTasks(url: string, target: ScriptVideoTarget, copyId: string) {
  const store = await connectScriptVideoStore(url)
  const { group, project } = target
  const scope = {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    workbench: 'ic' as const,
    ownerUserId: group.account.userId,
    projectId: project.id,
  }
  const timestamp = new Date().toISOString()
  try {
    for (const itemKey of ['100', '99', '02', '01']) {
      for (const kind of ['video', 'storyboard'] as const) {
        const id = 'svt_' + String(200 - Number(itemKey)) + (kind === 'video' ? '-a' : '-b')
        await store.createTask({
          id,
          scope,
          copyId,
          version: 1,
          kind,
          itemKey,
          status: 'pending',
          attempt: 1,
          profileKey: kind + '-default',
          requestKey: 'order-' + id,
          invocationId: null,
          result: {},
          errorCode: null,
          errorMessage: null,
          createdByUserId: scope.ownerUserId,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
      }
    }
  } finally {
    await store.disconnect()
  }
  return timestamp
}

test('IC-017 同毫秒任务按脚本数字行号返回，同一行先分镜后视频，重开不派单', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'order')
  const input = {
    requestKey: 'order-history',
    name: '百行脚本',
    scriptsText: Array.from({ length: 100 }, (_, i) => '竖屏 8 秒\n旁白：第' + (i + 1) + '段').join(
      '\n---\n',
    ),
  }
  const created = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', input), 201)
  assert.equal(created.version.rows[99]?.itemKey, '100')
  const copyId = created.copy.copyId
  const timestamp = await seedTiedTasks(h.space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!, target, copyId)
  const opened = bodyOf<{ tasks: Array<ScriptTaskView & { createdAt: string }> }>(
    await scriptVideoRequest(ctx, target, 'GET', '/' + copyId),
    200,
  )
  assert.deepEqual(
    opened.tasks.map((task) => task.itemKey + '-' + task.kind),
    [
      '01-storyboard',
      '01-video',
      '02-storyboard',
      '02-video',
      '99-storyboard',
      '99-video',
      '100-storyboard',
      '100-video',
    ],
  )
  for (const task of opened.tasks) assert.equal(task.createdAt, timestamp)
  const replay = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', input), 200)
  assert.deepEqual(replay.tasks, opened.tasks)
  assert.equal(h.simulator.operations.length, 0)
})

const directOrder = {
  requestKey: 'direct-video',
  name: '合成视频',
  scriptsText: '竖屏 8 秒\n旁白：出发。',
  settings: { autoGenerate: true, videoProfileKey: 'seedance', videoQuality: '1080p' },
}

test('IC-017 仅有 video.generate，Seedance 无 generation.video 标签仍按原档案核价和提交', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'direct')
  const { group } = target
  const sim = h.simulator
  seedDirectVideo(sim, group.namespace, 'seedance')
  videoPrice(sim, 'seedance', true)
  await configureTestModelBudget(h.base, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    entitlementId: openingIdFor(group.namespace),
    model: 'synthetic-seedance',
    operation: 'video.generate',
    ...videoBudget,
  })
  const profiles = async (purpose: string) =>
    bodyOf<{ profiles: unknown[] }>(
      await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=' + purpose),
      200,
    ).profiles
  assert.deepEqual(await profiles('media.generate'), [])
  const unfiltered = await scriptVideoRequest(ctx, target, 'GET', '/model-profiles')
  assert.deepEqual(
    bodyOf<{ profiles: unknown[] }>(unfiltered, 200).profiles,
    await profiles('video.generate'),
  )
  assert.partialDeepStrictEqual(await profiles('video.generate'), [
    {
      profileKey: 'seedance',
      purpose: 'video.generate',
      capabilities: ['video.generate', 'media.generate'],
      generation: { kinds: ['video'], maxCount: 1 },
      workflowOptions: [],
    },
  ])
  const pending = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', directOrder), 201)
  assert.equal(pending.tasks[0]?.status, 'pending')
  assert.equal(sim.operations.length, 0)
  const completed = await confirmVideos(ctx, target, pending)
  assert.equal(completed.tasks[0]?.status, 'succeeded')
  const sent = modelRequests(sim).map(modelSubmitBody)
  assert.equal(sent.length, 1)
  const quotes = sim.requests.filter((r) => r.path === '/v1/models/cost/quote')
  assert.ok(quotes.length > 0)
  for (const request of [...quotes.map(modelSubmitBody), ...sent]) {
    assert.partialDeepStrictEqual(request, {
      purpose: 'video.generate',
      profileKey: 'seedance',
      idempotencyKey: sent[0]?.idempotencyKey,
      expectedModel: { modelId: 'synthetic-seedance', configVersion: 1 },
      input: { generation: { kind: 'video', resolution: '1080p', count: 1, aspectRatio: '9:16' } },
    })
  }
  assert.equal(sim.operations.length, 1)
  await verifyPendingRecovery(h, target, pending, completed)
})

// 模拟原单已受理并结算，但脚本任务的成功写回丢失。只还原本用例的任务行。
async function verifyPendingRecovery(
  h: ModelHarness,
  target: ScriptVideoTarget,
  pending: ScriptDetail,
  completed: ScriptDetail,
) {
  const task = pending.tasks[0]!
  const { group, project } = target
  const owner = {
    ownerNamespace: group.namespace,
    ownerUserId: group.account.userId,
    workspaceId: group.workspaceId,
    workbench: 'ic' as const,
    projectId: project.id,
  }
  const store = await connectScriptVideoStore(h.space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!)
  try {
    const row = await store.findTask(owner, pending.copy.copyId, task.version, 'video', task.itemKey)
    assert.ok(row)
    assert.ok(
      await store.updateTask(
        owner,
        row.id,
        { status: 'pending', result: task.result, invocationId: null },
        row,
      ),
    )
  } finally {
    await store.disconnect()
  }
  const sim = h.simulator
  sim.setProfileEnabled(group.namespace, task.profileKey, false)
  await h.restart()
  const before = sim.requests.length
  const response = await scriptVideoRequest(
    scriptVideoContextOf(h),
    target,
    'POST',
    '/' + pending.copy.copyId + '/tasks/retry',
    {
      taskId: task.taskId,
      version: task.version,
      videoAction: 'quote',
    },
  )
  const recovered = bodyOf<ScriptDetail>(response, 200).tasks[0]!
  assert.equal(recovered.invocationId, completed.tasks[0]?.invocationId)
  assert.deepEqual(recovered.result, completed.tasks[0]?.result)
  assert.equal(
    sim.requests.slice(before).some((r) => r.path === '/v1/models/cost/quote'),
    false,
  )
  assert.equal(modelRequests(sim).length, 1)
  assert.equal(sim.operations.length, 1)
}

test('IC-017 生图档案和未授权档案不能派视频，工作流不借用 video.generate', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'excluded')
  const sim = h.simulator
  const ns = target.group.namespace
  seedDirectVideo(sim, ns, 'happywan')
  sim.seedProfile(ns, {
    purpose: 'media.generate',
    profileKey: 'image-only',
    modelId: 'synthetic-image',
    capabilities: ['generation.video'],
    parameters: { prompt: { type: 'string' } },
    generation: {
      kinds: ['image'],
      resolutions: [],
      aspectRatios: ['9:16'],
      maxCount: 1,
      maxReferences: 0,
      referenceRoles: [],
      workflows: [],
    },
  })
  const list = await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=media.generate')
  assert.deepEqual(bodyOf<{ profiles: unknown[] }>(list, 200).profiles, [])
  const create = (videoProfileKey: string, extra = {}) =>
    scriptVideoRequest(ctx, target, 'POST', '', {
      ...directOrder,
      requestKey: 'check-' + videoProfileKey,
      settings: { autoGenerate: true, videoProfileKey, ...extra },
    })
  assert.equal(
    (await create('happywan', { videoWorkflowRef: { key: 'scene.cut', version: 'v1' } })).status,
    422,
  )
  sim.setAuthorization(ns, 'happywan', 'revoked', null)
  const revoked = await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=video.generate')
  assert.deepEqual(bodyOf<{ profiles: unknown[] }>(revoked, 200).profiles, [])
  sim.seedProfile(ns, {
    purpose: 'video.generate',
    profileKey: 'prompt-only',
    modelId: 'synthetic-other',
    capabilities: ['video.generate'],
    parameters: { prompt: { type: 'string' } },
  })
  for (const key of ['image-only', 'happywan', 'prompt-only']) {
    const copy = bodyOf<ScriptDetail>(await create(key), 201)
    assert.equal(copy.tasks[0]?.status, 'failed')
  }
  assert.equal(
    sim.requests.some((r) => r.path === '/v1/models/cost/quote'),
    false,
  )
  assert.equal(modelRequests(sim).length, 0)
  assert.equal(sim.operations.length, 0)
})
