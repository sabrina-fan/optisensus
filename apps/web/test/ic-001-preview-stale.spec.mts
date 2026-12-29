import { expect, test, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildZip } from '../../api/test/support/imports-zip-builder.mts'
import { root } from './support/identity-fixtures.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
} from './support/permissions-web-api.mts'

test.use({ trace: 'off', viewport: { width: 1440, height: 900 } })

function archive() {
  const data = readFileSync(resolve(root, 'apps/web/public/ic-003/fixtures/mask-sample.png'))
  const metadata = { storageKey: 'private-cover', mimeType: 'image/png', bytes: data.length }
  const path = 'projects/scene/files/cover.png'
  const exportedAt = '2026-12-22T10:00:00.000Z'
  const project = {
    id: 'scene',
    title: '版本切换',
    createdAt: exportedAt,
    updatedAt: exportedAt,
    connections: [],
    viewport: { x: 0, y: 0, k: 1 },
    nodes: [
      {
        id: 'cover',
        type: 'image',
        title: '封面',
        position: { x: 110, y: 118 },
        width: 368,
        height: 252,
        metadata,
      },
    ],
  }
  const manifest = {
    exportedAt,
    app: 'infinite-canvas',
    version: 3,
    projects: [{ project, files: [{ path, ...metadata }] }],
  }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: path, data },
  ])
}

async function importWithPendingPreview(page: Page, apiBase: string, webBase: string) {
  const email = 'version@example.test'
  const { cookie } = await createSessionAccount(apiBase, email, 'preview')
  const workspace = await createWorkspace(apiBase, email, '版本工作室')
  await grantEntitlement(apiBase, cookie, workspace, 'ic')
  const name = cookie.slice(0, cookie.indexOf('='))
  const value = cookie.slice(name.length + 1).split(';')[0]!
  await page.context().addCookies([{ url: webBase, name, value }])
  const requests: string[] = []
  let pending: Route | undefined
  const failures: number[] = []
  await page.route(webBase + '/api/ic/canvas/**/media/preview?*', (route) => {
    const version = new URL(route.request().url()).searchParams.get('version')!
    requests.push(version)
    if (requests.length === 1) {
      pending = route
      return
    }
    const status = failures.shift()
    if (status) return route.fulfill({ status })
    return route.continue()
  })
  await page.goto(webBase + '/ic-001/canvas?workspaceId=' + workspace)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'scene.zip', mimeType: 'application/zip', buffer: archive() })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expect.poll(() => Boolean(pending)).toBe(true)
  return { late: pending!, workspace, cookie, requests, failures }
}

async function releaseOldPreview(
  page: Page,
  late: Route,
  apiBase: string,
  webBase: string,
  workspace: string,
) {
  const url = late.request().url()
  const headers = { Range: 'bytes=0-11' }
  const apiUrl = url.replace(
    webBase + '/api/ic/canvas/' + workspace,
    apiBase + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic',
  )
  const api = await page.request.get(apiUrl, { headers })
  expect(api.status()).toBe(412)
  expect(await api.json()).toMatchObject({ code: 'CANVAS_VERSION_CONFLICT' })
  const stale = await page.request.get(url, { headers })
  expect(stale.status()).toBe(412)
  expect(stale.headers()['cache-control']).toBe('no-store')
  expect(await stale.json()).toEqual({ code: 'CANVAS_PREVIEW_UNAVAILABLE', message: '无法预览该媒体' })
  await late.fulfill({ response: stale })
}

test('IC-001 保存后旧版预览返回脱敏 412，不污染新版画面', async ({ page }, info) => {
  const services = await startWebServices({ readThroughPlatform: true })
  const { apiBase, webBase } = services
  try {
    const blocked: string[] = []
    await blockExternal(page, webBase, blocked)
    const { late, workspace, cookie, requests, failures } = await importWithPendingPreview(
      page,
      apiBase,
      webBase,
    )
    const url = late.request().url()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('适应').click()
    const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/document'))
    await button('保存画布').click()
    expect((await saved).status()).toBe(200)
    const card = page.getByTestId('board').getByRole('article', { name: '封面' })
    await expect(card).toContainText('200 × 120')
    await releaseOldPreview(page, late, apiBase, webBase, workspace)
    await expect(card).toContainText('200 × 120')
    expect(requests).toEqual(['1', '2'])
    await expect(card.locator('img')).toHaveAttribute('src', /version=2&nodeId=cover/u)
    await page.screenshot({ path: info.outputPath('v2.png') })
    await button('新建空白画布').click()
    await expect(card).toHaveCount(0)
    // 当前加载遇到冲突或网关错误时，显示失败并等待用户重试。
    failures.push(412, 502)
    await page.getByTestId('canvas-item').filter({ hasText: '版本切换' }).click()
    const retry = card.getByRole('button', { name: '重试预览' })
    await expect(card.getByRole('alert')).toContainText('预览失败')
    expect(requests).toEqual(['1', '2', '2'])
    const retryWithStatus = async (status: number) => {
      const response = page.waitForResponse((r) => r.url() === url.replace('version=1', 'version=2'))
      await retry.press('Enter')
      expect((await response).status()).toBe(status)
      await expect(retry).toBeVisible()
    }
    await retryWithStatus(502)
    expect(requests).toEqual(['1', '2', '2', '2'])
    await revokeEntitlement(apiBase, cookie, workspace, 'ic')
    await retryWithStatus(403)
    await page.screenshot({ path: info.outputPath('revoked.png') })
    expect(requests).toEqual(['1', '2', '2', '2', '2'])
    expect((await page.request.get(url.replace('version=1', 'version=2'))).status()).toBe(403)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
