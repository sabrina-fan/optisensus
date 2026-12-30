import { imageEdit } from '../lib/business-api/ic.ts'
import { expect, project, projectId, reply, test, workspaceId } from './business-ic-media-http.mts'
import { capabilities, current, projects, reference, target } from './business-ic-media-image.mts'

const grant = {
  method: 'GET',
  purpose: 'transfer',
  url: 'https://media.invalid/original?sig=test',
  versionId: 'v#3',
}
const read = {
  method: 'POST' as const,
  url: project + '/assets/a%2F1/versions/v%233/read-grants',
  body: { purpose: 'transfer' },
}
const download = { method: 'GET' as const, url: grant.url, isolated: true }

test('IC-007 按原图版本申请授权，无凭据下载并交给蒙版解码', async ({ serve }) => {
  current(serve)
  serve({ ...read, response: reply({ grant }) })
  serve({ ...download, response: new Response('pixels', { headers: { 'Content-Type': 'image/png' } }) })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap')
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async (blob: Blob) => ({ type: blob.type, bytes: await blob.text() }),
  })
  try {
    expect(await imageEdit.readEditImage(target)).toEqual({ type: 'image/png', bytes: 'pixels' })
  } finally {
    if (previous) Object.defineProperty(globalThis, 'createImageBitmap', previous)
    else Reflect.deleteProperty(globalThis, 'createImageBitmap')
  }
})

test('IC-007 拒绝其他版本的授权，不下载', async ({ serve }) => {
  current(serve)
  serve({ ...read, response: reply({ grant: { ...grant, versionId: 'v2' } }) })
  await expect(imageEdit.readEditImage(target)).rejects.toThrow(/授权无效/u)
})

test('IC-007 下载授权失效不重复下载', async ({ serve }) => {
  current(serve)
  serve({ ...read, response: reply({ grant }) })
  serve({ ...download, response: new Response(null, { status: 403 }) })
  await expect(imageEdit.readEditImage(target)).rejects.toThrow(/读取失败/u)
})

const edit = { prompt: '山谷' }
const snapshot = {
  ...edit,
  profileKey: 'studio',
  configVersion: 4,
  modelId: 'model-a',
  aspectRatio: '1:1',
  count: 1,
  references: [reference],
}

test('IC-007 项目只读时终止编辑', async ({ serve }) => {
  projects(serve, false)
  await expect(imageEdit.prepareImageEdit(target, edit)).rejects.toThrow(/不可写/u)
})

test('IC-007 原图已换版时不申请旧版本授权', async ({ serve }) => {
  current(serve, 'v4')
  await expect(imageEdit.readEditImage(target)).rejects.toThrow(/版本已变更/u)
})

test('IC-007 编辑锁定原图和档案版本，重试前复核成功', async ({ serve }) => {
  current(serve)
  capabilities(serve)
  const prepared = await imageEdit.prepareImageEdit(target, edit)
  expect(prepared).toEqual(snapshot)
  current(serve)
  capabilities(serve)
  await expect(imageEdit.verifyEditRetry(workspaceId, projectId, prepared)).resolves.toBeUndefined()
})

test('IC-007 档案已更新时禁止编辑上传', async ({ serve }) => {
  current(serve)
  capabilities(serve, 5)
  const marked = new File(['abc'], 'mask.png', { type: 'image/png' })
  await expect(imageEdit.prepareImageEdit(target, { ...edit, marked })).rejects.toThrow(/模型版本已变更/u)
})

test('IC-007 新版本阻止重新派发，原键恢复仍可核验旧快照', async ({ serve }) => {
  current(serve)
  capabilities(serve, 5)
  await expect(imageEdit.verifyEditRetry(workspaceId, projectId, snapshot)).rejects.toThrow(/模型版本已变更/u)
  current(serve)
  await expect(imageEdit.verifyEditRetry(workspaceId, projectId, snapshot, true)).resolves.toBeUndefined()
})
