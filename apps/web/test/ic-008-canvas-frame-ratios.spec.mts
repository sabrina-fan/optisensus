import { expect, test } from '@playwright/test'
import { nodeRequest } from '../app/ic-001/canvas/canvas-node-request.ts'
import type { VideoGenerationReference } from '../lib/video-generation-types.ts'

const first = { role: 'first_frame', assetId: 'lake', versionId: 'lake-v2' } as const
const last = { role: 'last_frame', assetId: 'moon', versionId: 'moon-v4' } as const
const image = { role: 'reference', assetId: 'hill', versionId: 'hill-v3' } as const

function profile(provider: string, aspectRatios = ['9:16']) {
  return {
    provider,
    modelId: 'synthetic-video',
    profileKey: 'authorized-clip',
    purpose: 'video.generate',
    configVersion: 3,
    capabilities:
      provider === 'seedance' ? ['video.generate', 'media.generate'] : ['video.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string' as const, required: true },
      durationSec: { type: 'integer' as const, required: true },
    },
    generation: {
      kinds: ['video'],
      referenceRoles: ['first_frame', 'last_frame', 'reference'],
      aspectRatios,
      resolutions: ['480p', '720p'],
      maxCount: 1,
      maxReferences: 2,
      workflows: [],
    },
  }
}

function request(
  model: ReturnType<typeof profile>,
  references: VideoGenerationReference[],
  aspectRatio = '',
) {
  return nodeRequest(
    { kind: 'video', prompt: '湖上升月', inputs: [], references },
    { seconds: '5', resolution: '720p', aspectRatio },
    model,
  )
}

test('IC-008 HappyWan 授权单尾帧未填比例，不补固定比例或未发布的 adaptive', () => {
  expect(request(profile('happywan'), [last])).toStrictEqual({
    purpose: 'video.generate',
    profileKey: 'authorized-clip',
    parameters: { prompt: '湖上升月', durationSec: 5 },
    kind: 'video',
    count: 1,
    references: [last],
    resolution: '720p',
  })
})

test('IC-008 HappyWan 双帧未填比例保留输入顺序，普通参考仍使用档案默认比例', () => {
  const model = profile('happywan')
  const body = request(model, [first, last])
  expect(body.references).toEqual([first, last])
  expect(body).not.toHaveProperty('aspectRatio')
  expect(request(model, [image]).aspectRatio).toBe('9:16')
})

test('IC-008 HappyWan 已发布 adaptive 保留旧请求，禁固定比例及普通参考混用', () => {
  const model = profile('happywan', ['9:16', 'adaptive'])
  expect(request(model, [first]).aspectRatio).toBe('adaptive')
  expect(request(model, [first], 'adaptive')).toEqual(request(model, [first]))
  expect(() => request(model, [first], '9:16')).toThrow(/比例/u)
  expect(() => request(model, [last], '9:16')).toThrow()
  expect(() => request(model, [last, image])).toThrow()
  expect(() => request(profile('happywan'), [first], 'adaptive')).toThrow(/比例/u)
})

test('IC-008 HappyWan 尾帧未授权、超限时拒绝，其他适配器不继承单尾资格', () => {
  const model = profile('happywan')
  model.generation.referenceRoles = ['first_frame']
  expect(() => request(model, [last])).toThrow(/档案/u)
  const single = profile('happywan')
  single.generation.maxReferences = 1
  expect(() => request(single, [first, last])).toThrow(/档案/u)
  expect(() => request(profile('synthetic', ['adaptive']), [last])).toThrow()
})

test('IC-008 Seedance 需要首帧和已发布的 adaptive，不能按同名模型推断', () => {
  const model = profile('seedance', ['9:16', 'adaptive'])
  expect(request(model, [first]).aspectRatio).toBe('adaptive')
  expect(request(model, [first, last], 'adaptive').references).toEqual([first, last])
  expect(() => request(model, [last], 'adaptive')).toThrow()
  expect(() => request(model, [first], '9:16')).toThrow()
  expect(() => request(model, [first, image])).toThrow()
  expect(() => request(profile('seedance'), [first])).toThrow(/比例/u)
})
