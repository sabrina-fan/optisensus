import { expect } from '@playwright/test'
import { scriptVideo } from '../lib/business-api/ic.ts'
import { submitted, withDialog } from './business-ic-studio-video-dialog.mts'
import { draftOfDetail, patchInputOf } from '../lib/script-video-model.ts'
import { test, denied, now, projectPath } from './business-ic-studio-http.mts'

const task = {
  taskId: 'task-7',
  version: 3,
  kind: 'video' as const,
  itemKey: '2',
  status: 'failed' as const,
  attempt: 1,
  profileKey: 'local-video',
  invocationId: null,
  result: { videoPurpose: 'video.generate' },
  errorCode: 'FAILED',
  errorMessage: '失败',
  updatedAt: now,
}
const quote = {
  source: 'admin',
  estimate: 1500000,
  available: 8000000,
  priceVersion: 'p1',
  confirmation: 'b'.repeat(64),
}
const url = projectPath + '/script-videos/copy%2F1/tasks/retry'
const quoteCall = ['POST', url, { version: 3, taskId: 'task-7', videoAction: 'quote' }]
const settings = {
  shootingRequirements: '远景',
  aiStoryboard: false,
  autoGenerate: false,
  storyboardProfileKey: null,
  videoProfileKey: 'local-video',
  videoQuality: '720p',
  videoGenerateAudio: false,
  videoWorkflowRef: null,
}
const version = { version: 3, name: '短片', snapshotDigest: 'a'.repeat(64), createdAt: now }
const detail = {
  status: 'ok',
  copy: {
    copyId: 'copy/1',
    name: '短片',
    sourceExampleId: null,
    latestVersion: 3,
    createdAt: now,
    updatedAt: now,
  },
  version: { ...version, sourceExampleId: null, rows: [], settings },
  versions: [version],
  scriptsText: '远景',
  preview: {
    rows: [],
    settings,
    nodes: [],
    edges: [],
    nodeCount: 0,
    edgeCount: 0,
    warnings: [],
    canCreate: false,
  },
  tasks: [submitted],
  renders: [],
}

const base = scriptVideo.scriptVideoBasePath('w 1', 'p 2')
const profile = {
  profileKey: task.profileKey,
  displayName: '新版',
  modelId: 'movie-v2',
  purpose: 'video.generate',
  provider: 'http',
  configVersion: 2,
  available: true,
  unavailableReason: null,
  resolutions: ['720p'],
  generation: { kinds: ['video'], resolutions: ['720p'] },
  authorization: { authorized: true, state: 'active', expiresAt: null },
}
const catalog = base + '/model-profiles?purpose='
const profilesCall = ['GET', catalog + 'video.generate', '']
const priced = () => Response.json({ status: 'ok', quote })
function profiles(...entries: unknown[]) {
  return Response.json({ status: 'ok', profiles: entries })
}
function generate() {
  return scriptVideo.confirmScriptVideo(base, 'copy/1', task, [
    { ...profile, purpose: 'media.generate', modelId: 'old' },
    profile,
  ])
}

test('IC-017 新目录优先，只有缺少 generation 的旧档案可按显式能力回退', async ({ api }) => {
  const legacy = { ...profile, generation: undefined, capabilities: ['generation.video'] }
  api.respond(
    profiles(
      legacy,
      { ...legacy, profileKey: 'blank', generation: null },
      { ...legacy, profileKey: 'image', generation: { kinds: ['image'], resolutions: [] } },
    ),
  )
  expect((await scriptVideo.fetchScriptProfiles(base, 'video.generate')).map((p) => p.profileKey)).toEqual([
    'local-video',
  ])
  expect(api.requests).toEqual([profilesCall])
})
test('IC-017 旧任务按原用途回查，原单已恢复不重新核价确认', async ({ api }) => {
  const legacy = { ...task, result: {} }
  const run = () =>
    scriptVideo.confirmScriptVideo(base, 'copy/1', legacy, [{ ...profile, purpose: 'media.generate' }])
  api.respond(priced(), profiles(), Response.json({ ...detail, tasks: [{ ...submitted, result: {} }] }))
  await expect(run()).rejects.toThrow(/配置已更新/u)
  expect((await run()).tasks[0]).toMatchObject({ status: 'pending', attempt: 2 })
  expect(api.requests).toEqual([quoteCall, ['GET', catalog + 'media.generate', ''], quoteCall])
})
test('视频任务核价令牌无效时不提交', async ({ api }) => {
  api.respond(
    Response.json({ status: 'ok', quote: { ...quote, confirmation: 'invalid' } }),
    profiles(profile),
  )
  await expect(generate()).rejects.toThrow(/重新核价/u)
  expect(api.requests).toEqual([quoteCall, profilesCall])
})
test('IC-017 同名模型换版或拒绝核价均不确认', async ({ api }) => {
  api.respond(priced(), profiles({ ...profile, configVersion: 3 }), Response.json(denied, { status: 403 }))
  await expect(generate()).rejects.toThrow(/配置已更新/u)
  await expect(generate()).rejects.toMatchObject({ status: 403, code: 'ACCESS_DENIED' })
  expect(api.requests).toEqual([quoteCall, profilesCall, quoteCall])
})
test('IC-017 修改副本后刷新，保留空要求、画质和关闭音频，只写一个版本', async ({ api }) => {
  const old = { ...settings, videoQuality: '480p', videoGenerateAudio: true }
  const changed = { ...settings, shootingRequirements: '' }
  const saved = {
    ...detail,
    scriptsText: '海岸',
    copy: { ...detail.copy, latestVersion: 4 },
    version: { ...detail.version, version: 4, settings: changed },
    versions: [version, { ...version, version: 4 }],
    preview: { ...detail.preview, settings: changed },
  }
  api.respond(
    Response.json({ ...detail, version: { ...detail.version, settings: old } }),
    Response.json(saved),
    Response.json(saved),
  )
  const open = () => scriptVideo.fetchScriptCopy(base, 'copy/1')
  const original = await open()
  const draft = draftOfDetail(original)
  expect(draft.settings).toEqual(old)
  draft.scriptsText = '海岸'
  Object.assign(draft.settings, { shootingRequirements: '', videoQuality: '720p', videoGenerateAudio: false })
  const result = await scriptVideo.updateScriptCopy(base, 'copy/1', patchInputOf(original, draft, 'edit-4'))
  expect(result.copy.latestVersion).toBe(4)
  expect(draftOfDetail(await open())).toEqual({
    name: '短片',
    scriptsText: '海岸',
    rowSettings: [],
    settings: changed,
  })
  const path = base + '/copy%2F1'
  expect(api.requests).toEqual([
    ['GET', path, ''],
    [
      'PATCH',
      path,
      {
        expectedVersion: 3,
        requestKey: 'edit-4',
        name: '短片',
        scriptsText: '海岸',
        rowSettings: [],
        settings: changed,
      },
    ],
    ['GET', path, ''],
  ])
})
for (const action of ['取消', '确认', '提交被拒']) {
  test('确认视频核价并提交 · ' + action, async ({ api }) => {
    await withDialog(api, action, async () => {
      api.respond(
        priced(),
        profiles(profile),
        action === '提交被拒' ? Response.json(denied, { status: 403 }) : Response.json(detail),
      )
      return generate()
    })
  })
}
