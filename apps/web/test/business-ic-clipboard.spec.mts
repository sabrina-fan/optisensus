import { expect } from '@playwright/test'
import { canvasClipboard } from '../lib/business-api/ic.ts'
import { denied, node, ok, project, target, test } from './business-ic-canvas-offline.mts'

const base = '/api/ic/canvas/w%201/canvases/clipboard'
const token = 'cbc_' + 'A'.repeat(43)
const viewport = { x: 20, y: -30, k: 1.25, width: 920, height: 640 }
const destination = { ...project, id: 'target', version: 11 }
const canvas = {
  ...destination,
  version: 12,
  document: { ...project.document, nodes: [node, { ...node, id: 'new' }] },
}
const paste = () => canvasClipboard.pasteSelection(target.workspaceId, destination, token, viewport)

test('IC-002 跨画布仅上传原选区标识和保存版本，粘贴按目标版本返回新节点和待处理状态', async ({ http }) => {
  const expiresAt = new Date(Date.now() + 86400000).toISOString()
  http.reply = () => ok({ clipboard: { token, expiresAt } })
  const copied = await canvasClipboard.copySelection(target.workspaceId, project, [node.id])
  expect(copied).toBe(token)
  expect(canvasClipboard.clipboardToken.test(copied)).toBe(true)
  expect(http.calls).toEqual([
    ['POST', base + '/copy', { sourceCanvasId: project.id, sourceVersion: 3, selectedIds: [node.id] }],
  ])
  http.reply = () => ok({ canvas, pasted: { nodeIds: ['new'], pendingAssetNodeIds: ['new'] } })
  await expect(paste()).resolves.toMatchObject({
    canvas: { id: 'target', version: 12 },
    ids: ['new'],
    pending: true,
  })
  expect(http.calls.slice(1)).toEqual([
    [
      'POST',
      base + '/paste',
      {
        targetCanvasId: 'target',
        targetVersion: 11,
        token,
        viewport,
        idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/u),
      },
    ],
  ])
})

test('IC-002 令牌、目标、版本或节点回执异常均拒绝，不重发粘贴', async ({ http }) => {
  http.reply = () => ok({ clipboard: { token: 'local_invalid', expiresAt: '2027-01-05T12:00:00Z' } })
  await expect(canvasClipboard.copySelection(target.workspaceId, project, [node.id])).rejects.toThrow(
    '复制令牌无效',
  )
  for (const [result, ids] of [
    [{ ...canvas, id: 'other' }, ['new']],
    [{ ...canvas, version: 13 }, ['new']],
    [canvas, ['missing']],
    [canvas, ['new', 'new']],
  ] as const) {
    http.reply = () => ok({ canvas: result, pasted: { nodeIds: ids } })
    await expect(paste()).rejects.toThrow('无法确认粘贴结果')
  }
  expect(http.calls).toHaveLength(5)
})

test('IC-002 撤权、冲突和回执丢失不会触发自动补交', async ({ http }) => {
  http.reply = denied
  await expect(paste()).rejects.toThrow('权限已变化')
  http.reply = () => Response.json({ code: 'CANVAS_CONFLICT', message: '画布版本已变化' }, { status: 409 })
  await expect(paste()).rejects.toThrow('画布版本已变化')
  http.reply = () => {
    throw new TypeError('offline')
  }
  await expect(paste()).rejects.toThrow()
  expect(http.calls.map(([method, path]) => [method, path])).toEqual(Array(3).fill(['POST', base + '/paste']))
})
