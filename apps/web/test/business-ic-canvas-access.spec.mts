import { expect } from '@playwright/test'
import { director } from '../lib/business-api/ic.ts'
import { bundles } from '../lib/business-api/shared.ts'
import { root, target, test } from './business-ic-canvas-offline.mts'

test('IC-005 会话网关 502 仅在工作台明确返回 401 时视作退出', async ({ http }) => {
  const session = '/api/auth/get-session'
  const access = '/api/workbench/workbenches'
  for (const status of [401, 503, 200]) {
    http.reply = (path) => new Response(null, { status: path === session ? 502 : status })
    if (status === 401) await expect(director.directorUser()).resolves.toBeNull()
    else await expect(director.directorUser()).rejects.toThrow(/联网重试/u)
    expect(http.calls.splice(0)).toEqual([
      ['GET', session],
      ['GET', access],
    ])
  }
})

test('IC-005 人偶链接限定工作空间和模型文件，拒绝越界路径且不发起下载', ({ http }) => {
  const client = bundles.bundleClient(target.workspaceId, 'ic')
  const id = 'bnd_12345678-1234-1234-1234-123456789abc'
  expect(client.mediaURL(id, 'model')).toBe(root + '/bundles/' + id + '/media/model')
  expect(() => client.mediaURL('../' + id, 'model')).toThrow()
  expect(() => client.mediaURL(id, '../model')).toThrow()
  expect(http.calls).toEqual([])
})
