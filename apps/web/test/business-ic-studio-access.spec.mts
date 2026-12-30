import { expect } from '@playwright/test'
import { auth, models, preview } from '../lib/business-api/shared.ts'
import { test, denied, now, icPath, projectPath } from './business-ic-studio-http.mts'

for (const status of [200, 403]) {
  test('退出工作台只发送一次同源退出请求 ' + status, async ({ api }) => {
    api.respond(Response.json(status === 200 ? { status: 'ok' } : denied, { status }))
    const response = await auth.signOut()
    expect(response.status).toBe(status)
    expect(api.calls).toMatchObject([
      { method: 'POST', url: '/api/auth/sign-out', body: '', request: { credentials: 'same-origin' } },
    ])
  })
}

const base = models.modelSettingsBase('w 1', 'ic')
const selections = icPath + '/models/selections'
const purpose = 'video'
const defaults = { profileKey: 'video-local', defaultParameters: { duration: 5 } }
const selection = { ...defaults, purpose, updatedByUserId: 'user1', updatedAt: now }

test('读取模型选择、按用途保存默认模型、恢复默认模型后回读为空', async ({ api }) => {
  api.respond(
    Response.json({ status: 'ok', selection }),
    Response.json({ status: 'ok', selections: [selection] }),
    Response.json({ status: 'ok', reset: true, purpose }),
    Response.json({ status: 'ok', selections: [] }),
  )
  expect(await models.saveModelSelection(base, purpose, defaults)).toEqual(selection)
  expect(await models.fetchModelSelections(base)).toEqual([selection])
  await models.resetModelSelection(base, purpose)
  expect(await models.fetchModelSelections(base)).toEqual([])
  expect(api.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
    {
      method: 'PUT',
      url: selections + '/video',
      body: { profileKey: 'video-local', defaultParameters: { duration: 5 } },
    },
    { method: 'GET', url: selections, body: '' },
    { method: 'POST', url: selections + '/video/reset', body: {} },
    { method: 'GET', url: selections, body: '' },
  ])
})

test('模型选择拒绝读取、保存或恢复时返回拒绝码且不重试', async ({ api }) => {
  api.respond(...Array.from({ length: 3 }, () => Response.json(denied, { status: 403 })))
  const error = { status: 403, code: 'ACCESS_DENIED' }
  await expect(models.fetchModelSelections(base)).rejects.toMatchObject(error)
  await expect(models.saveModelSelection(base, purpose, defaults)).rejects.toMatchObject(error)
  await expect(models.resetModelSelection(base, purpose)).rejects.toMatchObject(error)
  expect(api.calls.map((c) => c.method)).toEqual(['GET', 'PUT', 'POST'])
})

for (const released of [true, false]) {
  test('释放深度校准预览租约保留服务端释放结果 ' + released, async ({ api }) => {
    const assets = preview.previewBasePath('w 1', 'ic', 'p 2')
    api.respond(Response.json({ status: 'ok', released }), Response.json(denied, { status: 403 }))
    const release = () => preview.releasePreviewLease(assets, 'a/1', 'v#2', 'lease-3')
    expect(await release()).toBe(released)
    await expect(release()).rejects.toMatchObject({ status: 403, code: 'ACCESS_DENIED' })
    const url = projectPath + '/assets/a%2F1/versions/v%232/preview/lease/release'
    expect(api.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual(
      Array(2).fill({ method: 'POST', url, body: { leaseId: 'lease-3' } }),
    )
  })
}
