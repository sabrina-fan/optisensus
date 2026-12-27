import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deriveVideoPolicy, initialVideoDraft, validateVideoDraft } from '../lib/video-generation-model.ts'
import { createSubmittingTask, parseVideoTasks, serializeVideoTasks } from '../lib/video-generation-tasks.ts'
import type { ModelCapability } from '../lib/model-settings-model.ts'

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
