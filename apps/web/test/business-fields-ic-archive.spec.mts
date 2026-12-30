import { expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import { pixel } from '../../api/test/support/bundle-fixtures.mts'
import { canvas, canvasBundle } from '../lib/business-api/ic.ts'
import { node, project, root, target, test, ok, archive } from './business-ic-canvas-offline.mts'

test('IC-001 教程复制用新标题，生成的 ZIP 保留提示词与素材摘要，错版拒绝', async ({ http }) => {
  const id = 'bnd_01234567-0123-0123-0123-012345678901'
  const digest = createHash('sha256').update(pixel).digest('hex')
  const media = { key: 'file-0', contentType: 'image/png', sha256: digest, bytes: pixel.length }
  const file = { storageKey: 'image:cover', mimeType: 'image/png', bytes: pixel.length, sha256: digest }
  const metadata = { storageKey: 'image:cover', prompt: '清晨的海岸' }
  const source = { id: 'lesson', title: '旧标题', nodes: [{ ...node, metadata }], connections: [] }
  const row = {
    id,
    source: 'tutorial' as const,
    visibility: 'shared' as const,
    mediaCount: 1,
    version: 1,
    revision: 2,
    key: 'lesson',
    kind: 'ic-canvas',
    title: '新标题',
    media: [media],
    payload: { project: source, files: [file] },
  }
  http.reply = () => new Response(new Uint8Array(pixel))
  const zip = await canvasBundle.boardFile(target.workspaceId, row)
  const parsed = parseImportArchive(Buffer.from(await zip.arrayBuffer()), {
    workbench: 'ic',
    fileName: zip.name,
  })
  expect(parsed.report.ready).toBe(true)
  expect(parsed.projects).toHaveLength(1)
  expect(parsed.projects[0]?.snapshot).toMatchObject({ title: '新标题', nodes: [{ id: 'pic', metadata }] })
  expect(parsed.projects[0]?.archiveFiles).toMatchObject([{ storageKey: 'image:cover', sha256: digest }])
  http.reply = () => new Response(new Uint8Array(pixel.length))
  await expect(canvasBundle.boardFile(target.workspaceId, row)).rejects.toThrow(/摘要不符/u)
  expect(http.calls).toEqual(Array(2).fill(['GET', root + '/bundles/' + id + '/media/file-0']))
})

test('IC-001 按重开版本复制一次，旧版本冲突后不自动重发', async ({ http }) => {
  const edited = { ...node, metadata: { ...node.metadata, prompt: '新海岸' } }
  const saved = { ...project, version: 4, document: { ...project.document, nodes: [edited] } }
  http.reply = () => ok({ canvas: saved })
  const current = await canvas.openCanvas(target.workspaceId, project.id)
  if (!current.ok) throw Error(current.error.message)
  const name = '合成 · 副本'
  http.reply = () => ok({ canvas: { ...saved, name, id: 'copy', version: 1 } })
  const copy = await canvas.manageCanvas(target.workspaceId, { kind: 'copy', project: current.value })
  expect(copy).toMatchObject({
    ok: true,
    value: { id: 'copy', name, version: 1, document: { nodes: [edited] } },
  })
  http.reply = () => Response.json({ code: 'CANVAS_VERSION_CONFLICT', message: '版本冲突' }, { status: 412 })
  expect(await canvas.manageCanvas(target.workspaceId, { kind: 'copy', project })).toMatchObject({
    ok: false,
    error: { status: 412 },
  })
  expect(http.calls).toEqual([
    ['GET', archive],
    ['POST', archive + '/copy', { expectedVersion: 4, name }],
    ['POST', archive + '/copy', { expectedVersion: 3, name }],
  ])
})
