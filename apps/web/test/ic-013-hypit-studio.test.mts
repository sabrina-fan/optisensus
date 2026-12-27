import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deriveVideoPolicy } from '../lib/video-generation-model.ts'
import type { ModelParameterField } from '../lib/model-settings-model.ts'
import type { VideoAsset, VideoModelPolicy } from '../lib/video-generation-types.ts'
import type { PersonalAssetEntryView } from '../lib/personal-assets-model.ts'
import {
  emptyCatalog,
  filterSourceChoices,
  initial,
  isTerminalHypitFailure,
  post,
  migrateDraft,
  requestVideo,
  selectVideoModel,
  videoDurationValues,
} from '../lib/hypit.ts'
import {
  consumeHypitPopostHandoff,
  draftFromHypitHandoff,
  hypitPopostHandoffKey,
  readHypitPopostHandoff,
  saveHypitPopostHandoff,
} from '../lib/hypit-popost-handoff.ts'
import { fullCapabilities } from './support/video-generation-fixtures.mts'

class MemoryStorage {
  private readonly values = new Map<string, string>()
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
  removeItem(key: string): void {
    this.values.delete(key)
  }
}

const SOURCE = { assetId: 'asset_video', versionId: 'version_video' }
const PLAN = {
  brief: '换成海边场景',
  prompt: '沿海岸线缓慢推镜',
  timeline: '0–3 秒 海岸',
  transcript: '海风',
  cuts: [1, 2],
}

function policyOf(duration?: ModelParameterField, profileKey = 'video-a'): VideoModelPolicy {
  const parameters = {
    prompt: { type: 'string' as const, required: true, minLength: 1, maxLength: 400 },
    aspectRatio: {
      type: 'enum' as const,
      required: false,
      default: '16:9',
      enum: ['16:9', '9:16'],
    },
    ...(duration ? { duration } : {}),
  }
  const policy = deriveVideoPolicy(
    fullCapabilities({
      profileKey,
      parameters,
      capabilities: ['generation.video', 'generation.role.video_reference'],
    }),
  )
  assert.ok(policy)
  return policy
}

test('Hypit 草稿把旧 seconds 迁移为目标时长，成片时长独立保存', () => {
  const migrated = migrateDraft({
    source: SOURCE,
    brief: '换个场景',
    language: 'ko',
    mode: 'detailed',
    seconds: 11,
    videoSeconds: 5,
    model: 'video-a',
    reference: true,
    plan: PLAN,
  })
  assert.equal(migrated.targetSeconds, 11)
  assert.equal(migrated.videoSeconds, 5)
  assert.deepEqual(migrated.source, SOURCE)
  assert.equal(migrated.language, 'ko')
  assert.equal(migrated.reference, true)
  assert.equal(migrateDraft({ targetSeconds: 9, seconds: 11 }).targetSeconds, 9)
  assert.equal(migrateDraft({}).targetSeconds, initial.targetSeconds)
  assert.equal(migrateDraft({}).videoSeconds, null)
})

test('Hypit 成片时长始终落在模型允许范围，旧非法时长不会被提交', () => {
  const enumDuration: ModelParameterField = {
    type: 'enum',
    required: true,
    default: '4',
    enum: ['4', '5', '8', '10'],
  }
  const policyA = policyOf(enumDuration, 'video-a')
  const policyB = policyOf({ ...enumDuration, default: '5', enum: ['5', '8', '10'] }, 'video-b')
  const items = { ...emptyCatalog, policies: [policyA, policyB] }
  assert.deepEqual(videoDurationValues(policyA), [4, 5, 8, 10])
  const selected = selectVideoModel(initial, items, policyB.profile.profileKey)
  assert.equal(selected.videoSeconds, 5)
  const draft = {
    ...initial,
    source: SOURCE,
    plan: PLAN,
    model: policyA.profile.profileKey,
    videoSeconds: 6,
  }
  const request = requestVideo(draft, items)
  assert.equal(request.parameters.duration, '4')
  const valid = requestVideo({ ...draft, videoSeconds: 10 }, items)
  assert.equal(valid.parameters.duration, '10')
  const noDuration = policyOf(undefined, 'video-no-duration')
  const noDurationRequest = requestVideo(
    { ...draft, model: noDuration.profile.profileKey, videoSeconds: 8 },
    { ...items, policies: [noDuration] },
  )
  assert.equal('duration' in noDurationRequest.parameters, false)
})

const projectVideo: VideoAsset = {
  id: 'asset_video',
  name: '海岸参考片段',
  category: 'video',
  status: 'active',
  contentType: 'video/mp4',
  versionId: 'version_video',
  fileName: 'coast.mp4',
  byteSize: 10,
  versionNumber: 2,
  sha256: 'a'.repeat(64),
}

const personalVideo: PersonalAssetEntryView = {
  id: 'personal_video',
  kind: 'video',
  title: '海边个人素材',
  content: null,
  assetVersionId: 'av_personal',
  file: {
    assetVersionId: 'av_personal',
    fileName: 'beach.mov',
    contentType: 'video/quicktime',
    byteSize: 20,
    sha256: 'b'.repeat(64),
    width: 640,
    height: 360,
    durationMs: 3000,
  },
  tags: ['旅行'],
  category: '人物',
  source: null,
  metadata: null,
  createdAt: '2026-12-26T00:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  references: [],
}

test('Hypit 素材搜索同时覆盖项目视频和个人视频', () => {
  const items = { ...emptyCatalog, assets: [projectVideo], personalVideos: [personalVideo] }
  assert.deepEqual(
    filterSourceChoices(items, '海岸').project.map((item) => item.id),
    ['asset_video'],
  )
  assert.deepEqual(
    filterSourceChoices(items, 'beach').personal.map((item) => item.id),
    ['personal_video'],
  )
  assert.deepEqual(
    filterSourceChoices(items, '旅行').personal.map((item) => item.id),
    ['personal_video'],
  )
  assert.deepEqual(filterSourceChoices(items, '不存在'), { project: [], personal: [] })
})

test('转写档案暂时不可用时保留原运行，恢复授权后可继续查询', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'HYPIT_MODEL_UNAVAILABLE' }, { status: 422 }),
  )
  const project = { workspaceId: 'w', projectId: 'p', storageKey: 's', canWrite: true }
  await assert.rejects(post(project, 'analyze', {}), (error: unknown) => !isTerminalHypitFailure(error))
})

test('其他会话、普通入口和过期交接链接无法读取或删除发起人的交接', () => {
  const storage = new MemoryStorage()
  const scope = { workspaceId: 'ws', projectId: 'project', session: 'A', handoff: 'one' }
  const draft = { script: 'A 的草稿', sourceName: 'A.mp4', sourceVersionId: 'v1' }
  saveHypitPopostHandoff(storage, scope, draft)
  const other = { ...scope, session: 'B' }
  assert.equal(readHypitPopostHandoff(storage, other), null)
  assert.equal(consumeHypitPopostHandoff(storage, other), null)
  assert.equal(consumeHypitPopostHandoff(storage, { ...scope, handoff: '' }), null)
  assert.equal(consumeHypitPopostHandoff(storage, { ...scope, handoff: 'old' }), null)
  saveHypitPopostHandoff(storage, other, { script: 'B 的草稿' })
  assert.deepEqual(consumeHypitPopostHandoff(storage, scope), draft)
  assert.equal(consumeHypitPopostHandoff(storage, other)?.script, 'B 的草稿')
})

test('Hypit 到 Popost 的交接按项目隔离、限长，消费后自动删除', () => {
  const storage = new MemoryStorage()
  const scope = { workspaceId: 'ws/a', projectId: 'project:1', session: 'session-a', handoff: 'transfer-1' }
  saveHypitPopostHandoff(storage, scope, {
    script: '海'.repeat(4500),
    sourceVersionId: 'av_source',
    sourceName: '参考原片',
  })
  const stored = readHypitPopostHandoff(storage, scope)
  assert.ok(stored)
  assert.equal(stored.script.length, 4000)
  assert.equal(stored.sourceVersionId, 'av_source')
  assert.notEqual(hypitPopostHandoffKey(scope), 'hypit:popost:ws%2Fa:project%3A1')
  assert.equal(readHypitPopostHandoff(storage, { ...scope, projectId: 'other' }), null)
  const draft = draftFromHypitHandoff(stored)
  assert.equal(draft.spec.script?.length, 4000)
  assert.equal(draft.spec.scenes[0]?.body.length, 600)
  assert.equal(draft.spec.scenes[0]?.visualVersionId, 'av_source')
  assert.deepEqual(consumeHypitPopostHandoff(storage, scope), stored)
  assert.equal(readHypitPopostHandoff(storage, scope), null)
})
