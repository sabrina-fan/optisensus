import { expect } from '@playwright/test'
import { runBusinessCall } from '../lib/business-api/contract.ts'
import { canvasPackage } from '../lib/business-api/ic.ts'
import { denied, ok, project, target, test, time } from './business-ic-canvas-offline.mts'

const base = '/api/ic/canvas/w%201/canvases'
const options = { projectIds: ['board-2', 'board-1'], exportedAt: time }
const media = {
  storageKey: 'cover:1',
  path: 'files/cover.png',
  bytes: 24,
  mimeType: 'image/png',
  sha256: 'd'.repeat(64),
}

function board(id: string, title: string) {
  const { edges, media: files, ...document } = project.document
  return {
    project: { id, title, createdAt: time, updatedAt: time, ...document, connections: edges },
    files: [...files, media],
  }
}

const selected = {
  app: 'infinite-canvas',
  version: 3,
  exportedAt: time,
  projects: [board('board-2', '乙的当前标题'), board('board-1', '甲的新标题')],
} as const

test('IC-001 选择画布时原序导出 v3 清单，指定导出时间与媒体摘要保持不变', async ({ http }) => {
  http.reply = () => ok({ package: selected })
  const result = await canvasPackage.exportCanvasPackage(target.workspaceId, options)
  expect(result).toEqual({ ok: true, value: selected })
  expect(http.calls).toEqual([['POST', base + '/export', options]])
  http.reply = () => denied()
  const rejected = await canvasPackage.exportCanvasPackage(target.workspaceId)
  expect(rejected).toMatchObject({ ok: false, error: { status: 403, code: 'FORBIDDEN' } })
  expect(http.calls.slice(1)).toEqual([['POST', base + '/export', {}]])
})

test('IC-001 选中画布、导出时间、清单版本或媒体记录错配时整包拒绝', async ({ http }) => {
  const [second, first] = selected.projects
  const unsafe = (path: string) => ({ ...second, files: [{ ...media, path }] })
  const mismatch = [
    { projects: [second] },
    { projects: [first, second] },
    { projects: [second, first, board('board-3', '未选画布')] },
    { version: 2 },
    { exportedAt: '2026-12-26T00:00:00Z' },
    { projects: [unsafe('../old.png'), first] },
    { projects: [{ ...second, files: [{ ...media, sha256: 'bad' }] }, first] },
    { projects: [{ ...second, project: { ...second.project, connections: null } }, first] },
  ]
  for (const fields of mismatch) {
    http.reply = () => ok({ package: { ...selected, ...fields } })
    const result = await canvasPackage.exportCanvasPackage(target.workspaceId, options)
    expect(result).toMatchObject({
      ok: false,
      error: { status: 200, code: 'CANVAS_ARCHIVE_RESPONSE_INVALID' },
    })
  }
  expect(http.calls).toHaveLength(mismatch.length)
})

test('IC-001 旧稿导入只传清单和备用摘要，整批回读新 ID，丢回执不重发', async ({ http }) => {
  const mediaDigests = { 'cover:1': 'a'.repeat(64) }
  const input = { package: selected, mediaDigests }
  const copies = [
    { ...project, version: 1, id: 'new-2', name: '乙的当前标题' },
    { ...project, version: 1, id: 'new-1', name: '甲的新标题' },
  ]
  http.reply = () => Response.json({ status: 'ok', canvases: copies }, { status: 201 })
  const imported = await canvasPackage.importCanvasPackage(target.workspaceId, input)
  expect(imported).toEqual({ ok: true, value: copies })
  http.reply = () => {
    throw new TypeError('合成断流')
  }
  const missing = await canvasPackage.importCanvasPackage(target.workspaceId, { package: selected })
  expect(missing).toMatchObject({ ok: false, error: { code: 'CANVAS_ARCHIVE_NETWORK_ERROR', status: 0 } })
  expect(http.calls).toEqual([
    ['POST', base + '/import', input],
    ['POST', base + '/import', { package: selected }],
  ])
})

test('IC-001 已写入但回执少项、重复或复用旧 ID 时先核对，不能当作新稿成功', async ({ http }) => {
  const second = { ...project, version: 1, id: 'new-2', name: '乙的当前标题' }
  const first = { ...project, version: 1, id: 'new-1', name: '甲的新标题' }
  const disputed = [
    [first],
    [second, { ...first, id: second.id }],
    [second, { ...first, id: 'board-1' }],
    [first, second],
    [second, { ...first, document: null }],
  ]
  for (const canvases of disputed) {
    http.reply = () => Response.json({ status: 'ok', canvases }, { status: 201 })
    expect(
      await runBusinessCall(() =>
        canvasPackage.importCanvasPackage(target.workspaceId, { package: selected }),
      ),
    ).toMatchObject({
      ok: false,
      error: { kind: 'uncertain', checkOriginal: true, status: 201 },
    })
  }
  expect(http.calls).toHaveLength(disputed.length)
})

test('IC-001 独立页传入旧稿空条目或不可序列化的文档时拒绝写入，不报回执未知', async ({ http }) => {
  const circular: Record<string, unknown> = {}
  circular.self = circular
  const invalid = [
    null,
    {},
    { package: { ...selected, projects: [null] } },
    { package: { ...selected, circular } },
  ]
  for (const value of invalid) {
    const input = value as Parameters<typeof canvasPackage.importCanvasPackage>[1]
    const outcome = await runBusinessCall(() => canvasPackage.importCanvasPackage(target.workspaceId, input))
    expect(outcome).toMatchObject({
      ok: false,
      error: { source: 'result', kind: 'rejected', code: 'INVALID_CANVAS_PACKAGE', checkOriginal: false },
    })
  }
  expect(http.calls).toEqual([])
})

test('IC-001 导出忽略调用方交互对象，按请求时的选中顺序验收回执', async ({ http }) => {
  const selection = { ...options, projectIds: [...options.projectIds], onClose: () => {} }
  http.reply = () => ok({ package: selected })
  const request = canvasPackage.exportCanvasPackage(target.workspaceId, selection)
  selection.projectIds.reverse()
  expect(await request).toEqual({ ok: true, value: selected })
  expect(http.calls).toEqual([['POST', base + '/export', options]])
})

test('IC-001 导出和写入回执状态错配，不能把受理当成成功', async ({ http }) => {
  const copies = selected.projects.map(({ project: source }, index) => ({
    ...project,
    id: 'created-' + index,
    name: source.title,
    version: 1,
  }))
  http.reply = () => Response.json({ status: 'ok', canvases: copies }, { status: 202 })
  const result = await runBusinessCall(() =>
    canvasPackage.importCanvasPackage(target.workspaceId, { package: selected }),
  )
  expect(result).toMatchObject({ ok: false, error: { kind: 'uncertain', checkOriginal: true, status: 202 } })
  http.reply = () => Response.json({ status: 'ok', package: selected }, { status: 206 })
  expect(await canvasPackage.exportCanvasPackage(target.workspaceId, options)).toMatchObject({
    ok: false,
    error: { code: 'CANVAS_ARCHIVE_RESPONSE_INVALID', status: 206 },
  })
})

test('IC-001 相同清单在途只发一次，不复用其他请求的结果，拒绝后新提交重新鉴权', async ({ http }) => {
  const input = { package: selected }
  const request = canvasPackage.importCanvasPackage(target.workspaceId, input)
  const duplicate = canvasPackage.importCanvasPackage(target.workspaceId, structuredClone(input))
  expect(await duplicate).toMatchObject({ ok: false, error: { code: 'CANVAS_PACKAGE_IMPORT_IN_PROGRESS' } })
  expect(await request).toMatchObject({ ok: false, error: { status: 403 } })
  expect(http.calls).toHaveLength(1)
  expect(await canvasPackage.importCanvasPackage(target.workspaceId, input)).toMatchObject({
    ok: false,
    error: { status: 403 },
  })
  expect(http.calls).toHaveLength(2)
})
