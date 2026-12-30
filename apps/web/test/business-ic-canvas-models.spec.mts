import { createHash } from 'node:crypto'
import { expect } from '@playwright/test'
import { directorModels } from '../lib/business-api/ic.ts'
import { personalAssets } from '../lib/business-api/shared.ts'
import { archive, denied, node, ok, root, target, test, time } from './business-ic-canvas-offline.mts'

const base = root + '/personal-assets'
const entries = base + '/entries'
const item = entries + '/m%2B1'
const bytes = Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
const digest = createHash('sha256').update(bytes).digest('hex')
const contentType = 'model/vnd.optisensus.bundle'
const metadata = {
  files: [['triangle.obj', bytes.length]],
  digest,
  thumbnail: 'data:image/svg+xml;base64,PHN2Zy8+',
}
const file = {
  assetVersionId: 'v1',
  fileName: 'model.ic3d',
  contentType,
  byteSize: bytes.length,
  sha256: digest,
  width: null,
  height: null,
  durationMs: null,
}
const entry = {
  id: 'm+1',
  kind: 'model' as const,
  title: '三角形',
  file,
  metadata,
  content: null,
  assetVersionId: 'v1',
  tags: [],
  category: null,
  source: null,
  createdAt: time,
  updatedAt: time,
  references: [],
}
const receipt = { receiptId: 'receipt', revision: 3, digest, entryCount: 1, savedAt: time }

test('IC-005 一次保存模型包、清单和缩略图，拒绝不重发，超限不上传', async ({ http }) => {
  const save = () => directorModels.saveModelBundle(base, entry.title, bytes, metadata)
  const body = {
    kind: 'model',
    title: '三角形',
    fileName: 'model.ic3d',
    contentType,
    contentBase64: bytes.toString('base64'),
    metadata,
  }
  http.reply = () => ok({ entry, receipt })
  await save()
  expect(http.calls.splice(0)).toEqual([['POST', entries, body]])
  http.reply = denied
  await expect(save()).rejects.toThrow(/禁止访问/u)
  expect(http.calls.splice(0)).toEqual([['POST', entries, body]])
  await expect(
    directorModels.saveModelBundle(base, '大图', bytes, { ...metadata, thumbnail: 'a'.repeat(4097) }),
  ).rejects.toThrow(/过大/u)
  expect(http.calls).toEqual([])
})

test('IC-005 个人列表保留模型与文本的类型和文件信息，读取模型核对条目与摘要', async ({ http }) => {
  const text = {
    ...entry,
    id: 't',
    kind: 'text',
    file: null,
    metadata: null,
    assetVersionId: null,
    content: '备注',
  }
  http.reply = () => ok({ entries: [text, entry], receipt: { ...receipt, entryCount: 2 } })
  const list = await personalAssets.listPersonalAssets(base)
  expect(http.calls.splice(0)).toEqual([['GET', base]])
  expect(list).toMatchObject({ ok: true, data: { count: 2, entries: [{ kind: 'text', file: null }, entry] } })
  if (!list.ok) throw new Error(list.message)
  const model = list.data.entries[1]!
  const read = () => directorModels.readModel(base, model)
  for (const [entryId, data] of [
    [entry.id, bytes],
    ['wrong', bytes],
    [entry.id, Buffer.from('tampered')],
  ] as const) {
    http.reply = () => ok({ entryId, contentBase64: data.toString('base64') })
    if (entryId !== entry.id) await expect(read()).rejects.toThrow(/内容异常/u)
    else if (data !== bytes) await expect(read()).rejects.toThrow(/摘要/u)
    else
      expect(await read()).toMatchObject({
        sha256: digest,
        bytes: bytes.length,
        stats: { triangles: 1, vertices: 3 },
      })
    expect(http.calls.splice(0)).toEqual([['GET', item + '/model']])
  }
  http.reply = denied
  expect(await personalAssets.listPersonalAssets(base)).toMatchObject({ ok: false, code: 'FORBIDDEN' })
  expect(http.calls).toEqual([['GET', base]])
})

test('IC-005 按画布版本加载项目模型副本，截断和内容被替换均拒绝', async ({ http }) => {
  const asset = {
    id: 'local',
    name: '三角形',
    version: 1,
    kind: 'model' as const,
    source: 'local' as const,
    sourceRef: 'project-model:m+1',
    bytes: bytes.length,
    sha256: digest,
  }
  const doc = {
    directorId: 'director',
    edges: [],
    media: [],
    nodes: [
      { ...node, id: 'director', type: 'director', metadata: { 'files:m+1': metadata.files } },
      { ...node, id: 'm+1', type: 'model', metadata: { mimeType: contentType, sha256: digest } },
    ],
  }
  const load = () =>
    directorModels.loadProjectModel(asset, doc, {
      workspaceId: target.workspaceId,
      canvasId: 'c+1',
      canvasVersion: 7,
    })
  for (const data of [bytes, bytes.subarray(1), Buffer.alloc(bytes.length)]) {
    http.reply = () => new Response(data, { headers: { 'content-type': contentType } })
    if (data === bytes) expect(await load()).toMatchObject({ sha256: digest, stats: { triangles: 1 } })
    else await expect(load()).rejects.toThrow(data.length === bytes.length ? /摘要/u : /大小/u)
    expect(http.calls.splice(0)).toEqual([['GET', archive + '/media/preview?version=7&nodeId=m%2B1']])
  }
})

for (const action of ['update', 'delete'] as const) {
  test(
    'IC-005 ' + (action === 'update' ? '编辑模型条目' : '移除个人模型') + '只提交指定条目，拒绝不重试',
    async ({ http }) => {
      const changes = { title: '新名称', tags: ['道具'], category: '几何' }
      const update = action === 'update'
      const mutate = () =>
        update
          ? personalAssets.updatePersonalEntry(base, entry.id, changes)
          : personalAssets.deletePersonalEntry(base, entry.id)
      const expected = [['POST', item + '/' + action, update ? changes : {}]]
      http.reply = () =>
        ok(update ? { entry: { ...entry, ...changes }, receipt } : { receipt: { ...receipt, entryCount: 0 } })
      expect(await mutate()).toMatchObject({
        ok: true,
        data: {
          entry: update ? { id: entry.id, ...changes } : null,
          receipt: { revision: 3, entryCount: update ? 1 : 0 },
        },
      })
      expect(http.calls.splice(0)).toEqual(expected)
      http.reply = denied
      expect(await mutate()).toMatchObject({ ok: false, code: 'FORBIDDEN' })
      expect(http.calls).toEqual(expected)
    },
  )
}
