import { imageWorkflow } from '../lib/business-api/ic.ts'
import { expect, project, projectId, reply, test, workspaceId } from './business-ic-media-http.mts'

const base = imageWorkflow.imageWorkflowBasePath(workspaceId, 'ic', projectId)
const retry = project + '/image-workflows/runs/r%2F1/items/i%232/retry'

test('IC-006 只重试指定失败项，保留已成功项和画布版本', async ({ serve }) => {
  const run = {
    runId: 'r/1',
    status: 'running',
    canvasVersion: 7,
    items: [
      { itemId: 'i1', status: 'succeeded', invocationId: 'old' },
      { itemId: 'i#2', status: 'running', invocationId: 'new' },
    ],
  }
  serve({ method: 'POST', url: retry, body: {}, response: reply({ run }) })
  expect(await imageWorkflow.retryImageWorkflowItem(base, 'r/1', 'i#2')).toEqual(run)
})

test('IC-006 重试冲突不再次派发', async ({ serve }) => {
  const code = 'ITEM_NOT_FAILED'
  serve({ method: 'POST', url: retry, body: {}, response: Response.json({ code }, { status: 409 }) })
  await expect(imageWorkflow.retryImageWorkflowItem(base, 'r/1', 'i#2')).rejects.toMatchObject({
    code,
    status: 409,
  })
})

test('IC-006 设计参考图仅返回可用图片的当前版本', async ({ serve }) => {
  const currentVersion = { contentType: 'image/webp', versionId: 'v3' }
  const asset = { id: 'a', name: '山谷', status: 'active', currentVersion }
  const assets = [
    asset,
    { ...asset, id: 'b', status: 'deleted' },
    { ...asset, id: 'c', currentVersion: null },
    { ...asset, id: 'd', currentVersion: { ...currentVersion, contentType: 'video/mp4' } },
  ]
  serve({ method: 'GET', url: project + '/assets', response: reply({ assets }) })
  expect(await imageWorkflow.projectImages(base)).toEqual([{ assetId: 'a', name: '山谷', versionId: 'v3' }])
})
