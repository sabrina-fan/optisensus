import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  deriveVideoPolicy,
  initialVideoDraft,
  nextVideoReferenceDraft,
  validateVideoDraft,
  videoPoliciesOf,
  videoRoleOptionLabel,
} from '../lib/video-generation-model.ts'
import type { VideoFormDraft, VideoModelPolicy } from '../lib/video-generation-types.ts'
import {
  ASSETS,
  fullCapabilities,
  fullPolicy,
  limitedPolicy,
  validDraft,
} from './support/video-generation-fixtures.mts'

function errorsOf(policy: VideoModelPolicy, mutate: (draft: VideoFormDraft) => void): string[] {
  const draft = validDraft(policy)
  mutate(draft)
  const result = validateVideoDraft(policy, draft, ASSETS, 'vid-invalid')
  assert.equal(result.ok, false)
  return result.ok ? [] : result.errors
}

test('视频模型能力从能力令牌与参数定义推导，不依赖供应商名称', () => {
  const full = deriveVideoPolicy(fullCapabilities())
  assert.ok(full)
  assert.deepEqual(full.roles, [
    'reference',
    'first_frame',
    'last_frame',
    'video_reference',
    'audio_reference',
  ])
  assert.equal(full.maxReferences, 4)
  assert.equal(full.maxCount, 2)
  assert.deepEqual(full.aspectRatios, ['16:9', '9:16'])
  assert.equal(full.supportsAudio, true)
  assert.equal(full.supportsNegativePrompt, true)

  const limited = limitedPolicy()
  assert.deepEqual(limited.roles, ['first_frame'])
  assert.equal(limited.maxReferences, 1)
  assert.equal(limited.maxCount, 1)
  assert.deepEqual(limited.aspectRatios, ['16:9'])
  assert.equal(limited.supportsAudio, false)
  assert.equal(limited.supportsNegativePrompt, false)

  assert.equal(deriveVideoPolicy(fullCapabilities({ capabilities: ['generation.image'] })), undefined)
  const otherProvider = deriveVideoPolicy(
    fullCapabilities({ profileKey: 'video-other', provider: 'another', modelId: 'anything' }),
  )
  assert.ok(otherProvider)
  assert.equal(otherProvider.maxReferences, 4)

  const models = videoPoliciesOf([
    fullCapabilities(),
    fullCapabilities({ profileKey: 'image-only', capabilities: ['generation.image'] }),
    fullCapabilities({
      profileKey: 'video-unavailable',
      available: false,
      unavailableReason: 'MODEL_PROFILE_DISABLED',
    }),
  ])
  assert.deepEqual(
    models.map((policy) => policy.profile.profileKey),
    ['video-ic', 'video-unavailable'],
  )
})

test('初始草稿取模型参数默认值、比例与数量，参考角色取首个可用角色', () => {
  const policy = fullPolicy()
  const draft = initialVideoDraft(policy)
  assert.equal(draft.profileKey, 'video-ic')
  assert.equal(draft.aspectRatio, '16:9')
  assert.equal(draft.parameterValues.aspectRatio, '16:9')
  assert.equal(draft.parameterValues.duration, '6')
  assert.equal(draft.parameterValues.generateAudio, false)
  assert.equal(draft.count, 1)
  assert.deepEqual(draft.references, [])

  const first = nextVideoReferenceDraft(policy, [], 'r1')
  assert.equal(first.role, 'reference')
  assert.equal(first.assetId, '')
  assert.equal(nextVideoReferenceDraft(limitedPolicy(), [], 'r2').role, 'first_frame')
  assert.equal(videoRoleOptionLabel('first_frame'), '首帧（first_frame）')
})

test('视频草稿校验构造包含比例、数量、声音与参考版本的能力请求', () => {
  const policy = fullPolicy()
  const draft = validDraft(policy)
  const result = validateVideoDraft(policy, draft, ASSETS, 'vid-test-1')
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.body, {
    purpose: 'media.generate',
    profileKey: 'video-ic',
    idempotencyKey: 'vid-test-1',
    kind: 'video',
    count: 1,
    aspectRatio: '9:16',
    parameters: {
      prompt: '合成海边日落镜头',
      negativePrompt: '合成负面词',
      duration: '6',
      aspectRatio: '9:16',
      generateAudio: true,
    },
    references: [
      { role: 'first_frame', assetId: 'asset_image_a', versionId: 'pv_image_a' },
      { role: 'last_frame', assetId: 'asset_image_b', versionId: 'pv_image_b' },
      { role: 'video_reference', assetId: 'asset_video', versionId: 'pv_video' },
      { role: 'audio_reference', assetId: 'asset_audio', versionId: 'pv_audio' },
    ],
  })

  const promptOnly = initialVideoDraft(policy)
  promptOnly.parameterValues.prompt = '仅提示词'
  promptOnly.references = []
  const minimal = validateVideoDraft(policy, promptOnly, ASSETS, 'vid-test-2')
  assert.equal(minimal.ok, true)
  if (minimal.ok) {
    assert.equal('references' in minimal.body, false)
    assert.equal(minimal.body.aspectRatio, '16:9')
    assert.equal(minimal.body.count, 1)
  }
})

test('视频草稿校验拒绝不支持的参考角色、媒体与单例重复', () => {
  const policy = fullPolicy()
  const limited = limitedPolicy()
  const limitedDraft = initialVideoDraft(limited)
  limitedDraft.parameterValues.prompt = '合成受限'
  limitedDraft.references = [{ id: 'r1', role: 'last_frame', assetId: 'asset_image_b' }]
  const unsupportedRole = validateVideoDraft(limited, limitedDraft, ASSETS, 'vid-limited')
  assert.equal(unsupportedRole.ok, false)
  if (!unsupportedRole.ok) {
    assert.ok(unsupportedRole.errors.some((message) => message.includes('角色不受当前模型支持')))
  }

  const wrongMedia = errorsOf(policy, (draft) => {
    draft.references = [{ id: 'r1', role: 'first_frame', assetId: 'asset_video' }]
  })
  assert.ok(wrongMedia.some((message) => message.includes('首帧需要图片素材')))

  const wrongAudio = errorsOf(policy, (draft) => {
    draft.references = [{ id: 'r1', role: 'audio_reference', assetId: 'asset_video' }]
  })
  assert.ok(wrongAudio.some((message) => message.includes('参考音频需要音频素材')))

  const duplicate = errorsOf(policy, (draft) => {
    draft.references = [
      { id: 'r1', role: 'first_frame', assetId: 'asset_image_a' },
      { id: 'r2', role: 'first_frame', assetId: 'asset_image_b' },
    ]
  })
  assert.ok(duplicate.some((message) => message.includes('首帧只能选择一个参考素材')))
})

test('视频草稿校验拒绝超限参考、缺素材与非法参数、比例或数量', () => {
  const policy = fullPolicy()
  const tooMany = errorsOf(policy, (draft) => {
    draft.references = Array.from({ length: 5 }, (_, index) => ({
      id: `r${index}`,
      role: 'reference',
      assetId: 'asset_image_a',
    }))
  })
  assert.ok(tooMany.some((message) => message.includes('最多支持 4 个参考输入')))

  const missingAsset = errorsOf(policy, (draft) => {
    draft.references = [{ id: 'r1', role: 'first_frame', assetId: 'missing' }]
  })
  assert.ok(missingAsset.some((message) => message.includes('未选择可用的项目素材')))

  assert.ok(
    errorsOf(policy, (draft) => {
      draft.parameterValues.prompt = ''
    }).some((message) => message.includes('prompt')),
  )
  assert.ok(
    errorsOf(policy, (draft) => {
      draft.parameterValues.duration = '7'
    }).some((message) => message.includes('duration')),
  )
  assert.ok(
    errorsOf(policy, (draft) => {
      draft.aspectRatio = '4:3'
    }).some((message) => message.includes('画面比例')),
  )
  assert.ok(
    errorsOf(policy, (draft) => {
      draft.count = 3
    }).some((message) => message.includes('生成数量')),
  )
})

test('视频草稿校验拒绝不可用模型与未声明比例的模型', () => {
  const unavailable = deriveVideoPolicy(
    fullCapabilities({
      available: false,
      unavailableReason: 'MODEL_AUTHORIZATION_REVOKED',
      authorization: { state: 'revoked', authorized: true, expiresAt: null },
    }),
  )
  assert.ok(unavailable)
  const draft = initialVideoDraft(unavailable)
  draft.parameterValues.prompt = '合成'
  const result = validateVideoDraft(unavailable, draft, ASSETS, 'vid-unavailable')
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.ok(result.errors.some((message) => message.includes('模型不可用：模型授权已撤销')))
  }

  const noRatio = deriveVideoPolicy(
    fullCapabilities({
      profileKey: 'video-no-ratio',
      parameters: { prompt: { type: 'string', required: true } },
    }),
  )
  assert.ok(noRatio)
  assert.deepEqual(noRatio.aspectRatios, [])
  const noRatioDraft = initialVideoDraft(noRatio)
  noRatioDraft.parameterValues.prompt = '合成'
  noRatioDraft.aspectRatio = '16:9'
  const ratioResult = validateVideoDraft(noRatio, noRatioDraft, ASSETS, 'vid-no-ratio')
  assert.equal(ratioResult.ok, false)
  if (!ratioResult.ok) {
    assert.ok(ratioResult.errors.some((message) => message.includes('未声明画面比例选项')))
  }
})

test('视频预览显示管理员估价、明确零价与未知风险，退款后按净额展示', async () => {
  const { videoQuoteText, videoFeeText } = await import('../lib/video-price.ts')
  const price = { source: 'unknown' as const, estimate: null, priceVersion: 'p1' }
  assert.match(videoQuoteText(price), /费用未知.*超.*预算/u)
  assert.match(videoQuoteText({ ...price, source: 'provider', estimate: 0 }), /0\.00/u)
  assert.match(videoQuoteText({ ...price, source: 'admin', estimate: 1200000 }), /管理员估价.*1\.20/u)
  assert.match(
    videoFeeText({ ...price, gross: 12000000, refunded: 3000000, net: 9000000, review: null }),
    /实扣.*12.*退款.*3.*净额.*9/u,
  )
})

test('OPT-JIMENG 刷新后首帧模式按档案比例提交，未发布文生模式不能空投', () => {
  const profile = {
    ...fullCapabilities({
      provider: 'jimeng',
      modelId: 'seedance2.0mini',
      capabilities: ['media.generate'],
      parameters: {
        prompt: { type: 'string', required: false },
        durationSec: { type: 'integer', required: true, min: 4, max: 7, default: 6 },
      },
    }),
    generation: {
      kinds: ['video'],
      workflows: [],
      referenceRoles: ['first_frame'],
      maxCount: 1,
      maxReferences: 1,
      aspectRatios: ['9:16'],
      resolutions: ['720p'],
      modes: ['image2video'],
    },
  }
  const policy = deriveVideoPolicy(profile)
  assert.ok(policy)
  const draft = initialVideoDraft(policy)
  draft.parameterValues.prompt = '合成'
  draft.parameterValues.resolution = '720p'
  assert.equal(validateVideoDraft(policy, draft, ASSETS, 'text').ok, false)
  draft.references = [{ role: 'first_frame', assetId: ASSETS[0]!.id, id: 'first' }]
  const result = validateVideoDraft(policy, draft, ASSETS, 'image')
  assert.ok(result.ok, JSON.stringify(result))
  assert.equal(result.body.aspectRatio, '9:16')
  const invalid = { ...profile, generation: { ...profile.generation, modes: ['session'] } }
  assert.equal(deriveVideoPolicy(invalid), undefined)
})
