import { fundVideo, videoPrice } from './support/ic-video-price.mts'
import { confirmVideos } from './support/script-video-http-videos.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generationResponseOf } from './support/mp-005-generation-flow.mts'
import { projectModelsPath, startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import type { SimGenerationConfig } from './support/mp-005-simulator-types.mts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { modelRequests, modelSubmitBody, taskOf } from './support/script-video-http-model-helpers.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  errorOf,
  scriptVideoContextOf,
  scriptVideoRequest,
  seedScriptVideoModels,
  type ScriptDetail,
  type ScriptVideoTarget,
} from './support/script-video-http-flow.mts'

async function checkReceipt(
  harness: ModelHarness,
  target: ScriptVideoTarget,
  task: ScriptDetail['tasks'][number],
) {
  assert.ok(task.invocationId)
  assert.equal(task.result.width, 864)
  assert.equal(task.result.height, 496)
  assert.equal(task.result.durationMs, 12000)
  const path = projectModelsPath(target, target.project.id, '/generate/' + task.invocationId)
  const collect = async () =>
    generationResponseOf(await harness.request(path, { cookie: target.group.account.cookie }), 200)
  const receipt = await collect()
  assert.equal(receipt.invocation.invocationId, task.invocationId)
  assert.ok(receipt.invocation.usageId)
  assert.equal(receipt.registered.length, 1)
  assert.equal(receipt.registered[0]?.version.versionId, task.result.assetVersionId)
  const repeated = await collect()
  assert.equal(repeated.invocation.usageId, receipt.invocation.usageId)
  assert.deepEqual(repeated.registered, receipt.registered)
}

async function usageCounts(harness: ModelHarness, target: ScriptVideoTarget) {
  const response = await harness.request(
    '/v1/workbench/workspaces/' + target.group.workspaceId + '/workbenches/ic/usage/summary',
    { cookie: target.group.account.cookie },
  )
  return bodyOf<{ counts: { reservations: number; ledgerEntries: number } }>(response, 200).counts
}

function videoSubmitBodies(harness: ModelHarness) {
  return modelRequests(harness.simulator, 'media.generate').map(modelSubmitBody)
}

const paramsInput = {
  requestKey: 'video-params',
  name: '合成横屏',
  scriptsText: '横屏 12 秒\n旁白：出发。',
  settings: {
    autoGenerate: true,
    videoProfileKey: 'seedance-video-async',
    videoQuality: '480p',
    videoGenerateAudio: false,
    shootingRequirements: '跟拍',
  },
}

// 定制构建 script-video/page-0c0ac75aa0d49120.js 的视频节点与 MP-005 GenerationInput。
test('IC-017 提交所选视频档位，重复提交和重开沿用原单', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'params')
  videoPrice(harness.simulator, 'seedance-video-async', true)
  await fundVideo(harness.base, target.group, 'vendor-l-seedance-async-v1')
  seedLProfiles(harness.simulator, target.group.namespace)
  const post = () => scriptVideoRequest(ctx, target, 'POST', '', paramsInput)
  const before = await usageCounts(harness, target)
  const pending = bodyOf<ScriptDetail>(await post(), 201)
  assert.equal(taskOf(pending, 'video', '01').status, 'pending')
  assert.equal(modelRequests(harness.simulator).length, 0)
  assert.deepEqual(await usageCounts(harness, target), before)
  const first = await confirmVideos(ctx, target, pending)
  const task = taskOf(first, 'video', '01')
  assert.equal(first.version.settings.videoQuality, '480p')
  const metadata = first.preview.nodes.find((node) => node.role === 'video')?.metadata
  assert.equal(metadata?.vquality, '480p')
  assert.equal(metadata?.size, '864x496')
  assert.equal(metadata?.seconds, '12')
  assert.equal(metadata?.generateAudio, false)
  assert.equal(videoSubmitBodies(harness).length, 1)
  const sent = videoSubmitBodies(harness)[0]!
  assert.equal(sent.profileKey, 'seedance-video-async')
  assert.deepEqual(sent.parameters, {
    prompt:
      '根据以下原稿和拍摄要求制作一条完整视频，按节点指定的画幅和时长拍摄。人物只说台词，不念署名、角色标签和动作说明。准确读出数字。\n\n横屏 12 秒\n旁白：出发。\n\n跟拍',
    durationSec: 12,
    generateAudio: false,
  })
  assert.deepEqual(
    sent.input,
    {
      generation: { kind: 'video', references: [], aspectRatio: '16:9', resolution: '480p', count: 1 },
    },
    task.errorCode ?? undefined,
  )
  assert.equal(task.status, 'succeeded')
  await checkReceipt(harness, target, task)
  const billed = await usageCounts(harness, target)
  assert.equal(billed.reservations, before.reservations + 1)
  assert.ok(billed.ledgerEntries > before.ledgerEntries)
  const replay = bodyOf<ScriptDetail>(await post(), 200)
  assert.deepEqual(replay.tasks, first.tasks)
  const reopened = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'GET', `/${first.copy.copyId}`),
    200,
  )
  assert.deepEqual(reopened.tasks, first.tasks)
  assert.deepEqual(await usageCounts(harness, target), billed)
  assert.equal(reopened.version.settings.videoQuality, '480p')
  assert.equal(reopened.version.settings.videoGenerateAudio, false)
  assert.equal(harness.simulator.operations.filter((op) => op.kind === 'submit').length, 1)
  assert.equal(videoSubmitBodies(harness).length, 1)
})

test('IC-017 旧档案 resolutions 为空时保留默认清晰度预览，提交不带档位', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'legacy')
  videoPrice(harness.simulator, 'video-default', true)
  await fundVideo(harness.base, target.group, 'vendor-l-video-v1')
  seedScriptVideoModels(harness.simulator, target)
  const pending = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'video-legacy',
      name: '合成竖屏',
      scriptsText: '横屏 12 秒\n旁白：出发。',
      rowSettings: [{ ratio: '9:16', seconds: 8 }],
      settings: { autoGenerate: true, videoProfileKey: 'video-default' },
    }),
    201,
  )
  assert.equal(taskOf(pending, 'video', '01').status, 'pending')
  const copy = await confirmVideos(ctx, target, pending)
  assert.equal(taskOf(copy, 'video', '01').status, 'succeeded')
  assert.equal(copy.version.settings.videoQuality, '720p')
  assert.equal(copy.version.settings.videoGenerateAudio, true)
  const metadata = copy.preview.nodes.find((node) => node.role === 'video')?.metadata
  assert.equal(metadata?.size, '720x1280')
  assert.equal(metadata?.seconds, '8')
  const requests = modelRequests(harness.simulator, 'media.generate').map(modelSubmitBody)
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0]?.input, {
    generation: { kind: 'video', references: [], aspectRatio: '9:16', count: 1 },
  })
  assert.partialDeepStrictEqual(requests[0]?.parameters, { durationSec: 8, generateAudio: true })
})

const videoConfig: SimGenerationConfig = {
  kinds: ['video'],
  aspectRatios: ['16:9', '9:16'],
  resolutions: ['720p'],
  maxCount: 1,
  referenceRoles: [],
  maxReferences: 0,
  workflows: [],
}

test('IC-017 生成约束有私有字段、缺项、非法值或重复档位时拒绝整个能力响应', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'unsafe')
  seedScriptVideoModels(harness.simulator, target)
  for (const generation of [
    { ...videoConfig, credentialAlias: 'sensitive-fixture' },
    { ...videoConfig, providerOptions: { endpoint: 'sensitive-fixture' } },
    { ...videoConfig, workflows: [{ key: 'test', versions: ['v1'], endpoint: 'sensitive-fixture' }] },
    { ...videoConfig, resolutions: undefined },
    { ...videoConfig, resolutions: ['720p', '720p'] },
    { ...videoConfig, resolutions: ['720P'] },
    { ...videoConfig, maxCount: 0 },
    null,
  ]) {
    harness.simulator.setCapabilityExtra({ generation })
    const response = await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=media.generate')
    errorOf(response, 502, 'PLATFORM_RESPONSE_INVALID')
    assert.doesNotMatch(response.text, /sensitive-fixture/u)
  }
  const blocked = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'unsafe-video',
      name: '无效档案',
      scriptsText: '竖屏 8 秒\n旁白：出发。',
      settings: { autoGenerate: true, videoProfileKey: 'video-default' },
    }),
    201,
  )
  assert.equal(taskOf(blocked, 'video', '01').errorCode, 'PLATFORM_RESPONSE_INVALID')
  assert.equal(modelRequests(harness.simulator).length, 0)
})

test('IC-017 查询视频档案保留用途筛选，只显示已发布的安全生成约束', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'public')
  const ns = target.group.namespace
  const published = { ...videoConfig, workflows: [{ key: 'custom', versions: ['v1', 'v2'] }] }
  const profile = harness.simulator.seedProfile(ns, {
    purpose: 'media.generate',
    profileKey: 'published',
    modelId: 'synthetic-video',
    providerOptions: { endpoint: 'private-fixture' },
    credentialAlias: 'private-fixture',
    generation: published,
  })
  profile.draft.generation = { ...videoConfig, resolutions: ['1080p'] }
  harness.simulator.seedProfile(ns, {
    purpose: 'media.generate',
    profileKey: 'draft-only',
    modelId: 'synthetic-video',
    generation: videoConfig,
    published: false,
  })
  harness.simulator.seedProfile(ns, {
    purpose: 'script.storyboard',
    profileKey: 'text',
    modelId: 'synthetic-text',
  })
  const response = await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=media.generate')
  const { profiles } = bodyOf<{ profiles: Record<string, unknown>[] }>(response, 200)
  assert.deepEqual(
    profiles.map((profile) => profile.profileKey),
    ['published'],
  )
  assert.doesNotMatch(response.text, /credentialAlias|providerOptions|endpoint|private-fixture/u)
  assert.deepEqual(profiles[0]?.generation, published)
  const call = harness.simulator.requests.find((record) => record.path === '/v1/models/capabilities')
  assert.ok(call)
  const query = new URLSearchParams(call.search)
  assert.equal(query.get('purpose'), 'media.generate')
  assert.equal(query.get('includeGeneration'), 'true')
})

test('IC-017 不支持所选档位时零送单，发布新档位后手动重试仍使用原选择', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'limited')
  videoPrice(harness.simulator, 'video-default', true)
  await fundVideo(harness.base, target.group, 'vendor-l-video-v1')
  const ns = target.group.namespace
  seedScriptVideoModels(harness.simulator, target)
  harness.simulator.publish(ns, 'video-default', { generation: videoConfig })
  const failed = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'video-limited',
      name: '合成竖屏',
      scriptsText: '竖屏 8 秒\n旁白：出发。',
      settings: { autoGenerate: true, videoProfileKey: 'video-default', videoQuality: '1080p' },
    }),
    201,
  )
  assert.equal(modelRequests(harness.simulator).length, 0)
  assert.equal(harness.simulator.operations.length, 0)
  assert.partialDeepStrictEqual(taskOf(failed, 'video', '01'), {
    status: 'failed',
    invocationId: null,
    errorCode: 'SCRIPT_VIDEO_RESOLUTION_UNSUPPORTED',
    errorMessage: '当前视频模型不支持 1080p，请更改清晰度或选择其他模型。',
  })
  assert.equal(failed.version.settings.videoQuality, '1080p')
  harness.simulator.publish(ns, 'video-default', {
    generation: { ...videoConfig, resolutions: ['720p', '1080p'] },
  })
  const path = '/' + failed.copy.copyId + '/tasks/retry'
  const pending = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', path, { kind: 'video' }),
    200,
  )
  assert.equal(taskOf(pending, 'video', '01').status, 'pending')
  const retried = await confirmVideos(ctx, target, pending)
  assert.equal(taskOf(retried, 'video', '01').status, 'succeeded')
  const requests = modelRequests(harness.simulator).map(modelSubmitBody)
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0]?.input, {
    generation: { kind: 'video', references: [], aspectRatio: '9:16', resolution: '1080p', count: 1 },
  })
  assert.partialDeepStrictEqual(requests[0]?.parameters, { durationSec: 8, generateAudio: true })
})

test('IC-017 旧中台省略 generation 时兼容，发布档位后默认 720p 精确透传', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'upgrade')
  videoPrice(harness.simulator, 'video-default', true)
  await fundVideo(harness.base, target.group, 'vendor-l-video-v1')
  seedScriptVideoModels(harness.simulator, target)
  const create = async (requestKey: string) => {
    const pending = bodyOf<ScriptDetail>(
      await scriptVideoRequest(ctx, target, 'POST', '', {
        requestKey,
        name: '默认清晰度',
        scriptsText: '竖屏 8 秒\n旁白：出发。',
        settings: { autoGenerate: true, videoProfileKey: 'video-default' },
      }),
      201,
    )
    assert.equal(taskOf(pending, 'video', '01').status, 'pending')
    const copy = await confirmVideos(ctx, target, pending)
    assert.equal(taskOf(copy, 'video', '01').status, 'succeeded')
  }
  harness.simulator.setCapabilityExtra({ generation: undefined })
  await create('before-upgrade')
  harness.simulator.setCapabilityExtra(undefined)
  harness.simulator.publish(target.group.namespace, 'video-default', {
    generation: { ...videoConfig, resolutions: ['1080p', '720p', '480p'] },
  })
  await create('after-upgrade')
  const inputs = modelRequests(harness.simulator).map((request) => modelSubmitBody(request).input)
  assert.deepEqual(inputs, [
    { generation: { kind: 'video', references: [], aspectRatio: '9:16', count: 1 } },
    { generation: { kind: 'video', references: [], aspectRatio: '9:16', resolution: '720p', count: 1 } },
  ])
})
