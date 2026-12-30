import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deriveVideoPolicy, initialVideoDraft, validateVideoDraft } from '../lib/video-generation-model.ts'
import { createSubmittingTask, parseVideoTasks, serializeVideoTasks } from '../lib/video-generation-tasks.ts'
import type { ModelCapability } from '../lib/model-settings-model.ts'
import { fetchVideoCreationModels, recoverVideoGeneration } from '../lib/video-generation-client.ts'
import { nodeProfiles } from '../app/ic-001/canvas/canvas-node-client.ts'
import { nodeRequest } from '../app/ic-001/canvas/canvas-node-request.ts'
import { emptyCatalog, initial, migrateDraft, requestVideo } from '../lib/hypit.ts'

const generation = {
  kinds: ['video'],
  referenceRoles: ['reference', 'video_reference', 'first_frame', 'last_frame'],
  maxReferences: 2,
  maxCount: 1,
  aspectRatios: ['adaptive', '9:16'],
  resolutions: ['480p', '720p'],
  workflows: [],
}
const profile: ModelCapability = {
  profileKey: 'clip',
  purpose: 'media.generate',
  capabilities: ['media.generate'],
  provider: 'synthetic',
  modelId: 'demo',
  displayName: '合成',
  configVersion: 1,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  available: true,
  unavailableReason: null,
  rateLimit: null,
  parameters: {
    prompt: { type: 'string', required: true },
    durationSec: { type: 'integer', required: true, min: -1, max: 30, default: 5 },
  },
}
const assets = ['image/png', 'video/mp4'].map((contentType, i) => ({
  id: 'a' + i,
  versionId: 'v' + i,
  contentType,
  status: 'active',
  name: '素材',
  versionNumber: 1,
  sha256: 'a'.repeat(64),
  category: 'media',
  fileName: 'clip',
  byteSize: 100,
}))
const ref = (role: string, i: number) => ({ role, id: role, assetId: 'a' + i })

test('IC-008 旧视频档案未声明比例参数时按模型默认生成，拒绝残留比例', () => {
  const model = {
    ...profile,
    provider: 'http',
    capabilities: ['generation.video'],
    parameters: { prompt: profile.parameters.prompt! },
    generation: { ...generation, resolutions: [], aspectRatios: ['16:9', '2:1'] },
  }
  const policy = deriveVideoPolicy(model)
  assert.ok(policy)
  const draft = initialVideoDraft(policy)
  draft.parameterValues.prompt = '合成'
  const result = validateVideoDraft(policy, draft, [], 'default-ratio')
  assert.ok(result.ok)
  assert.equal('aspectRatio' in result.body, false)
  assert.equal('aspectRatio' in result.body.parameters, false)
  draft.aspectRatio = '16:9'
  assert.equal(validateVideoDraft(policy, draft, [], 'stale-ratio').ok, false)
})

test('IC-008 结构化档案控制比例、分辨率、数量与参考场景，顶层参数不混入模型参数', () => {
  const model = { ...profile, generation }
  const policy = deriveVideoPolicy(model)
  assert.ok(policy)
  assert.deepEqual(policy.roles, generation.referenceRoles)
  const draft = initialVideoDraft(policy)
  draft.parameterValues.prompt = '山间'
  draft.parameterValues.resolution = '720p'
  draft.references = [ref('reference', 0), ref('video_reference', 1)]
  const accepted = validateVideoDraft(policy, draft, assets, 'key')
  assert.deepEqual(accepted, {
    ok: true,
    body: {
      purpose: 'media.generate',
      profileKey: 'clip',
      idempotencyKey: 'key',
      kind: 'video',
      aspectRatio: 'adaptive',
      resolution: '720p',
      count: 1,
      parameters: { prompt: '山间', durationSec: 5 },
      references: [
        { role: 'reference', assetId: 'a0', versionId: 'v0' },
        { role: 'video_reference', assetId: 'a1', versionId: 'v1' },
      ],
    },
  })
  const frames = [ref('first_frame', 0), ref('last_frame', 0)]
  assert.ok(validateVideoDraft(policy, { ...draft, references: frames }, assets, 'key').ok)
  for (const patch of [
    { count: 2 },
    { aspectRatio: '1:1' },
    { parameterValues: { ...draft.parameterValues, resolution: '1080p' } },
    { references: [...frames, ref('reference', 0)] },
    { references: frames, aspectRatio: '9:16' },
    { references: [ref('first_frame', 0), ref('reference', 0)] },
    { references: [ref('first_frame', 1)] },
    { references: [ref('video_reference', 0)] },
    { references: [ref('mask', 0)] },
  ]) {
    assert.equal(
      validateVideoDraft(policy, { ...draft, ...patch }, assets, 'key').ok,
      false,
      JSON.stringify(patch),
    )
  }
})
test('IC-008 旧令牌档案可用，显式非视频或损坏能力不得降级扩权', () => {
  const legacy = {
    ...profile,
    capabilities: ['generation.video', 'generation.role.reference', 'generation.max_count.2'],
  }
  assert.equal(deriveVideoPolicy(legacy)?.maxCount, 2)
  for (const change of [
    { kinds: ['image'] },
    { maxReferences: 9 },
    { referenceRoles: ['unknown'] },
    { resolutions: ['bad'] },
    { maxCount: 0 },
  ]) {
    const bad = { ...legacy, generation: { ...generation, ...change } }
    assert.equal(deriveVideoPolicy(bad), undefined)
  }
})
test('IC-008 原单刷新后按原键、尺寸和顺序恢复', () => {
  const request = {
    purpose: 'media.generate',
    profileKey: 'clip',
    kind: 'video',
    idempotencyKey: 'same',
    parameters: { prompt: '合成' },
    aspectRatio: 'adaptive',
    resolution: '720p',
    count: 1,
    references: [{ role: 'reference', assetId: 'a0', versionId: 'v0' }],
  } as const
  const task = createSubmittingTask({
    request: { ...request, references: [...request.references] },
    now: new Date().toISOString(),
    profileDisplayName: '合成',
  })
  assert.deepEqual(parseVideoTasks(serializeVideoTasks([task]))[0]?.request, request)
})

test('IC-008 未发布尺寸不构造比例或分辨率，保留明示角色和数量', () => {
  const model = {
    ...profile,
    capabilities: ['generation.video'],
    generation: { ...generation, maxCount: 3, aspectRatios: [], resolutions: [] },
  }
  const policy = deriveVideoPolicy(model)
  assert.ok(policy)
  assert.deepEqual(policy.roles, generation.referenceRoles)
  const draft = initialVideoDraft(policy)
  draft.count = 3
  draft.parameterValues.prompt = '合成'
  const result = validateVideoDraft(policy, draft, assets, 'key')
  assert.ok(result.ok)
  assert.equal('resolution' in result.body, false)
  assert.equal('aspectRatio' in result.body, false)
  draft.references = [ref('first_frame', 0), ref('video_reference', 1)]
  assert.ok(validateVideoDraft(policy, draft, assets, 'key').ok)
  assert.ok(deriveVideoPolicy({ ...model, capabilities: profile.capabilities }))
})
test('IC-008 编辑和延长按实际视频判断，编辑必须原时长，草稿和过期授权阻断', () => {
  const model: ModelCapability & { generation: typeof generation } = {
    ...profile,
    generation,
    parameters: {
      ...profile.parameters,
      omniReferenceTaskType: { type: 'enum', required: false, enum: ['edit', 'extend'] },
      draft: { type: 'boolean', required: false },
    },
  }
  const policy = deriveVideoPolicy(model)
  assert.ok(policy)
  const draft = initialVideoDraft(policy)
  const run = () => validateVideoDraft(policy, draft, assets, 'key').ok
  draft.parameterValues = {
    prompt: '合成',
    resolution: '720p',
    durationSec: '-1',
    omniReferenceTaskType: 'edit',
  }
  draft.references = [ref('reference', 0)]
  assert.equal(run(), false)
  draft.references = [ref('reference', 1)]
  assert.equal(run(), true)
  draft.parameterValues.durationSec = '5'
  assert.equal(run(), false)
  draft.parameterValues.omniReferenceTaskType = 'extend'
  assert.equal(run(), true)
  draft.parameterValues.draft = true
  assert.equal(run(), false)
  draft.parameterValues.resolution = '480p'
  assert.equal(run(), true)
  const expired = {
    ...policy,
    profile: {
      ...policy.profile,
      authorization: { ...profile.authorization, expiresAt: '2020-01-01T00:00:00Z' },
    },
  }
  assert.equal(validateVideoDraft(expired, draft, assets, 'key').ok, false)
})

const direct = ['seedance', 'happywan'].map((profileKey, i) => ({
  ...profile,
  profileKey,
  purpose: 'video.generate',
  capabilities: ['video.generate', i ? 'generation.video' : 'media.generate'],
  generation: {
    ...generation,
    aspectRatios: ['9:16'],
    resolutions: i ? generation.resolutions : [...generation.resolutions, '1080p'],
  },
  parameters: { ...profile.parameters, generateAudio: { type: 'boolean' as const, required: false } },
}))

test('IC-008 IC、CY 和画布各一次读取授权视频目录，拒绝歧义、过期和错型', async (t) => {
  const old = { ...profile, capabilities: ['generation.video'] }
  const profiles = [
    ...direct,
    old,
    { ...old, profileKey: 'same' },
    { ...direct[0], profileKey: 'same' },
    { ...old, profileKey: 'wrong', purpose: 'text.generate' },
    { ...old, profileKey: 'still', generation: { ...generation, kinds: ['image'] } },
    {
      ...old,
      profileKey: 'expired',
      authorization: { ...old.authorization, expiresAt: '2000-01-01T00:00:00Z' },
    },
    { ...old, profileKey: 'revoked', authorization: { ...old.authorization, authorized: false } },
  ]
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    calls.push(init.method + ' ' + path)
    return Response.json({ status: 'ok', profiles })
  })
  const lists = [
    await fetchVideoCreationModels('w'),
    await fetchVideoCreationModels('w', 'cy'),
    await nodeProfiles('w', 'video'),
  ]
  assert.deepEqual(
    calls,
    ['ic', 'cy', 'ic'].map(
      (wb) => 'GET /api/workbench/workspaces/w/workbenches/' + wb + '/models/capabilities?generation=video',
    ),
  )
  for (const list of lists)
    assert.deepEqual(
      list.map((p) => p.profileKey),
      ['seedance', 'happywan', 'clip'],
    )
})

for (const model of direct)
  test('IC-008 ' + model.profileKey + ' 项目及画布按真实用途和规格生成，刷新只查原键', async (t) => {
    const policy = deriveVideoPolicy(model)
    assert.ok(policy)
    const draft = initialVideoDraft(policy)
    draft.parameterValues = { prompt: '风声', durationSec: '5', generateAudio: false, resolution: '720p' }
    const result = validateVideoDraft(policy, draft, [], 'key')
    assert.ok(result.ok)
    const body = result.body
    assert.equal(body.purpose, 'video.generate')
    assert.equal(body.parameters.generateAudio, false)
    const plan = { kind: 'video' as const, prompt: '风声', inputs: [], references: [] }
    const canvas = nodeRequest(plan, { seconds: '5', size: '720x1280', generateAudio: 'false' }, model)
    assert.equal(canvas.purpose, body.purpose)
    assert.equal(canvas.resolution, '720p')
    assert.deepEqual(canvas.parameters, body.parameters)
    assert.throws(() => nodeRequest(plan, {}, { ...model, purpose: 'image.generate' }))
    const task = createSubmittingTask({
      request: body,
      now: new Date().toISOString(),
      profileDisplayName: '合成',
    })
    const restored = parseVideoTasks(serializeVideoTasks([task]))[0]
    assert.ok(restored)
    assert.deepEqual(restored.request, body)
    const calls: unknown[] = []
    t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
      assert.ok(typeof init.body === 'string')
      calls.push([path, JSON.parse(init.body)])
      return Response.json({ code: 'VIDEO_ORDER_NOT_FOUND' }, { status: 404 })
    })
    await assert.rejects(recoverVideoGeneration('/generate', restored.request), {
      code: 'VIDEO_ORDER_NOT_FOUND',
    })
    assert.deepEqual(calls, [
      ['/generate/video/recover', { operation: 'video.generate', idempotencyKey: 'key' }],
    ])
  })

test('IC-008 Hypit 使用已发布规格并保留原单用途，同键换用途不能复用旧草稿', () => {
  const model = direct[0]!
  const policy = deriveVideoPolicy(model)
  assert.ok(policy)
  const previous = deriveVideoPolicy({ ...model, purpose: 'media.generate' })
  assert.ok(previous)
  const form = initialVideoDraft(previous)
  form.parameterValues = { prompt: '树影', durationSec: '5', resolution: '720p' }
  assert.equal(validateVideoDraft(policy, form, [], 'key').ok, false)
  const request = requestVideo(
    {
      ...initial,
      model: model.profileKey,
      source: { assetId: 'source', versionId: 'v1' },
      plan: { prompt: '树影', brief: '', timeline: '', transcript: '', cuts: [] },
      videoSeconds: 6,
    },
    { ...emptyCatalog, policies: [policy] },
  )
  assert.equal(request.purpose, 'video.generate')
  assert.equal(request.parameters.durationSec, 6)
  assert.equal(request.resolution, model.generation.resolutions[0])
  assert.deepEqual(migrateDraft({ task: { request, status: 'pending' } }).task?.request, request)
})

test('IC-008 项目与画布按服务档案约束同一组首尾帧，不偷换固定比例或带回旧值', () => {
  function prepare(provider: string, ratios: string[], roles: string[], ratio: string) {
    const model = {
      ...profile,
      provider,
      purpose: 'video.generate',
      capabilities: ['video.generate'],
      generation: { ...generation, aspectRatios: ratios },
    }
    const policy = deriveVideoPolicy(model)
    assert.ok(policy)
    const draft = initialVideoDraft(policy)
    draft.parameterValues = { prompt: '落日', resolution: '720p', durationSec: '5', aspectRatio: '4:3' }
    draft.aspectRatio = ratio
    draft.references = roles.map((role) => ref(role, 0))
    return validateVideoDraft(policy, draft, assets, 'original-frame-key')
  }
  const fixed = ['9:16']
  const adaptive = ['9:16', 'adaptive']
  const tail = ['last_frame']
  const pair = ['first_frame', 'last_frame']
  const result = prepare('happywan', fixed, tail, '')
  assert.ok(result.ok)
  assert.equal('aspectRatio' in result.body, false)
  assert.equal('aspectRatio' in result.body.parameters, false)
  assert.deepEqual(result.body.references, [{ role: 'last_frame', assetId: 'a0', versionId: 'v0' }])
  assert.ok(prepare('happywan', fixed, pair, '').ok)
  assert.ok(prepare('happywan', adaptive, tail, 'adaptive').ok)
  assert.ok(prepare('seedance', adaptive, pair, 'adaptive').ok)
  assert.equal(prepare('seedance', adaptive, tail, 'adaptive').ok, false)
  assert.equal(prepare('seedance', [], pair, '').ok, false)
  assert.equal(prepare('happywan', fixed, tail, 'adaptive').ok, false)
  for (const provider of ['happywan', 'seedance']) {
    assert.equal(prepare(provider, adaptive, pair, '9:16').ok, false)
    assert.equal(prepare(provider, adaptive, ['first_frame', 'reference'], 'adaptive').ok, false)
    assert.equal(prepare(provider, adaptive, ['last_frame', 'last_frame'], 'adaptive').ok, false)
  }
})
