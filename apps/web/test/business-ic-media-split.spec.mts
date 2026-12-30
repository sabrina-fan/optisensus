import { loadImageCreationState, saveImageCreationState } from '../lib/image-creation-storage.ts'
import { installGlobal } from './business-ic-canvas-offline.mts'
import { image } from '../lib/business-api/ic.ts'
import {
  bench,
  date,
  expect,
  invocation,
  project,
  projectId,
  reply,
  test,
  workspaceId,
} from './business-ic-media-http.mts'
import { asset, projects, reference, source } from './business-ic-media-image.mts'

for (const canWrite of [true, false]) {
  test('IC-007 拆单复核项目可写状态 ' + canWrite, async ({ serve }) => {
    projects(serve, canWrite)
    expect(await image.fetchImageProjects(workspaceId)).toEqual({
      ok: true,
      projects: [{ ...source, canWrite }],
    })
  })
}

test('IC-007 拆单复核只返回当前有效参考版本，排除已删除素材', async ({ serve }) => {
  const assets = [asset, { ...asset, id: 'removed', status: 'deleted' }]
  serve({ method: 'GET', url: project + '/assets', response: reply({ assets }) })
  expect(await image.fetchImageAssets(workspaceId, projectId)).toEqual({
    ok: true,
    assets: [
      {
        id: 'a/1',
        name: '山',
        versionId: 'v#3',
        contentType: 'image/png',
        byteSize: 3,
        digest: 'a'.repeat(64),
      },
    ],
  })
})

test('IC-007 拆单项目与参考列表拒绝授权时无写入', async ({ serve }) => {
  const code = 'PROJECT_FORBIDDEN'
  for (const url of [bench + '/projects', project + '/assets'])
    serve({ method: 'GET', url, response: Response.json({ code }, { status: 403 }) })
  const rejected = { ok: false, kind: 'rejected', status: 403, error: { code } }
  expect(await image.fetchImageProjects(workspaceId)).toMatchObject(rejected)
  expect(await image.fetchImageAssets(workspaceId, projectId)).toMatchObject(rejected)
})

const task = {
  id: 'part2',
  idempotencyKey: 'key2',
  status: 'uncertain' as const,
  createdAt: date,
  updatedAt: date,
  snapshot: {
    split: { id: 'batch', index: 2, total: 3 },
    prompt: '山谷',
    profileKey: 'studio',
    configVersion: 4,
    modelId: 'model-a',
    aspectRatio: '1:1',
    count: 1,
    references: [reference],
  },
}
const request = {
  method: 'POST' as const,
  url: project + '/models/generate/recover',
  redirect: 'error' as const,
  body: {
    purpose: 'media.generate',
    profileKey: 'studio',
    expectedModel: { modelId: 'model-a', configVersion: 4 },
    idempotencyKey: 'key2',
    parameters: { prompt: '山谷' },
    kind: 'image',
    count: 1,
    aspectRatio: '1:1',
    references: [{ role: 'reference', assetId: 'a/1', versionId: 'v#3' }],
  },
}

function receipt(configVersion: number, replayed: boolean) {
  return reply({
    replayed,
    invocation: { ...invocation, configVersion, status: 'unknown' },
    generation: null,
    registered: [],
  })
}

test('IC-007 原键找回未知分张回执，保留快照并继续待查', async ({ serve }) => {
  serve({ ...request, response: receipt(4, true) })
  expect(await image.lookupImageTask(workspaceId, projectId, task)).toMatchObject({
    id: 'part2',
    idempotencyKey: 'key2',
    snapshot: task.snapshot,
    status: 'pending',
    invocationId: 'inv/1',
    invocation: { status: 'unknown' },
    replayed: true,
    registered: [],
  })
})

test('IC-007 非重放回执不能冒充原单', async ({ serve }) => {
  serve({ ...request, response: receipt(4, false) })
  await expect(image.lookupImageTask(workspaceId, projectId, task)).rejects.toThrow(/未取得任务号/u)
})

test('IC-007 拒绝模型版本不同的分张回执，不重发', async ({ serve }) => {
  serve({ ...request, response: receipt(5, true) })
  await expect(image.lookupImageTask(workspaceId, projectId, task)).rejects.toThrow(/版本不匹配/u)
})
for (const mode of ['split', 'lookupOnly']) {
  test('IC-007 刷新后保留新草稿，按旧单原键和素材版本只查一次 ' + mode, async ({ serve }) => {
    const storage = new Map<string, string>()
    const restore = installGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    })
    try {
      const draft = {
        prompt: '新海岸',
        profileKey: 'new-model',
        aspectRatio: '16:9',
        countInput: '3',
        references: [{ ...reference, versionId: 'v#4' }],
      }
      const { split, ...shared } = task.snapshot
      const snapshot = mode === 'split' ? { ...shared, split } : { ...shared, lookupOnly: true as const }
      saveImageCreationState('alice', projectId, draft, [{ ...task, registered: [], snapshot }])
      const state = loadImageCreationState('alice', projectId)
      expect(state.draft).toEqual(draft)
      expect(loadImageCreationState('bob', projectId).tasks).toEqual([])
      const original = state.tasks[0]
      if (!original) throw new Error('旧单丢失')
      serve({ ...request, response: receipt(4, true) })
      expect(await image.lookupImageTask(workspaceId, projectId, original)).toMatchObject({
        id: 'part2',
        idempotencyKey: 'key2',
        snapshot: original.snapshot,
        status: 'pending',
        invocationId: 'inv/1',
        replayed: true,
        registered: [],
      })
      expect(loadImageCreationState('alice', projectId).draft).toEqual(draft)
    } finally {
      restore()
    }
  })
}
