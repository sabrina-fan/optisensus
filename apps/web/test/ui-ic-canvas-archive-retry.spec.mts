import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import { canvasArchive } from '../../api/test/support/canvas-archive-fixture.mts'
import { root } from './support/identity-fixtures.mts'
import {
  assignMemberByEmail,
  createSessionAccount,
  inviteMember,
  permissionApiRequest,
  removeMember,
} from './support/permissions-web-api.mts'
import {
  browserCanvasPath,
  canvasItem,
  canvasesPath,
  doubleSubmit,
  expectListRecovered,
  openLibrary,
  openWorkspace,
  recordCanvasRequests,
  registerArchiveSuite,
  seedWorkspace,
  showDetailPane,
  showLibraryPane,
  signInAs,
  wait,
} from './support/ui-ic-canvas-archive-fixture.mts'

const getFixture = registerArchiveSuite({
  email: 'ic-canvas-archive-retry@example.test',
  accountName: '重试验收',
  workspaceName: '画布档案重试工作空间',
  canvasCount: 3,
  canvasName: (index) => `重试作品 ${index}`,
})

test('导出重复点击只请求一次，失败后键盘重试并回焦', async ({ page }) => {
  const fixture = getFixture()
  const id = fixture.canvases[0]!.id
  const archivePath = browserCanvasPath(fixture.workspaceId, '/canvases/' + id + '/archive')
  let attempts = 0
  await page.route(fixture.services.webBase + archivePath, async (route) => {
    attempts += 1
    await wait(80)
    if (attempts === 1) {
      return route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_EXPORT_UNAVAILABLE', message: '导出暂不可用' },
      })
    }
    return route.continue()
  })
  await openLibrary(page, fixture)
  const button = page.getByTestId('archive-export-button')
  const status = page.getByTestId('archive-export-status')
  await doubleSubmit(button)
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(status).toContainText('导出暂不可用')
  await expect(button).toBeFocused()
  expect(attempts).toBe(1)

  const download = page.waitForEvent('download')
  await button.press('Enter')
  const file = await download
  await expect(status).toHaveAttribute('data-state', 'success')
  await expect(button).toBeFocused()
  expect(attempts).toBe(2)
  expect(file.suggestedFilename()).toBe('canvas-' + id + '.zip')
  const downloadPath = await file.path()
  expect(downloadPath).toBeTruthy()
  const parsed = parseImportArchive(await readFile(downloadPath ?? ''), {
    workbench: 'ic',
    fileName: 'web-exported.zip',
  })
  expect(parsed.report.ready).toBe(true)
  expect(parsed.format).toMatchObject({ kind: 'infinite-canvas', version: 3 })
  expect(parsed.projects).toHaveLength(1)
  console.log(
    JSON.stringify({
      scenario: 'export-retry',
      attempts,
      file: file.suggestedFilename(),
      ready: parsed.report.ready,
      projects: parsed.projects.length,
    }),
  )
})

test('导入重复点击只提交一次，失败保留文件并可重试落库', async ({ page }) => {
  const fixture = getFixture()
  const { workspace } = await seedWorkspace(fixture, '档案导入控制', 0)
  const importPath = browserCanvasPath(workspace, '/canvases/archive/import')
  let attempts = 0
  await page.route(fixture.services.webBase + importPath, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    attempts += 1
    await wait(100)
    if (attempts === 1) {
      return route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_IMPORT_UNAVAILABLE', message: '导入暂不可用' },
      })
    }
    return route.continue()
  })
  await openWorkspace(page, fixture, workspace)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.getByTestId('archive-file-input').setInputFiles({
    name: 'synthetic-import.zip',
    mimeType: 'application/zip',
    buffer: canvasArchive(),
  })
  const button = page.getByTestId('archive-import-button')
  const status = page.getByTestId('archive-import-status')
  await doubleSubmit(button)
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(status).toContainText('导入暂不可用')
  await expect(button).toBeFocused()
  expect(attempts).toBe(1)
  const before = await permissionApiRequest(fixture.services.apiBase, canvasesPath(workspace), {
    cookie: fixture.account.cookie,
  })
  expect(before.body.canvases).toEqual([])

  await button.press('Enter')
  await expect(status).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('canvas-item')).toHaveCount(1)
  await expect(page.getByTestId('canvas-detail')).toBeVisible()
  expect(attempts).toBe(2)
  const after = await permissionApiRequest(fixture.services.apiBase, canvasesPath(workspace), {
    cookie: fixture.account.cookie,
  })
  expect(after.body.canvases).toHaveLength(1)
  console.log(JSON.stringify({ scenario: 'import-retry', attempts, persisted: 1 }))
})

test('刷新重复点击只请求一次，失败保留选中并可重试', async ({ page }) => {
  const fixture = getFixture()
  const { workspace, ids } = await seedWorkspace(fixture, '档案刷新控制', 2)
  await openWorkspace(page, fixture, workspace, ids[0]!)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', ids[0]!)
  const listPath = browserCanvasPath(workspace, '/canvases')
  let attempts = 0
  await page.route(fixture.services.webBase + listPath, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    attempts += 1
    await wait(80)
    if (attempts === 1) {
      return route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_LIST_UNAVAILABLE', message: '列表暂不可用' },
      })
    }
    return route.continue()
  })
  const refresh = page.getByTestId('canvas-refresh-button')
  await doubleSubmit(refresh)
  const error = page.getByTestId('canvas-list-error')
  await expect(error).toBeVisible()
  await expect(error).toContainText('列表暂不可用')
  await expect(refresh).toBeFocused()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', ids[0]!)
  expect(attempts).toBe(1)

  await refresh.press('Enter')
  await expectListRecovered(page, ids[0]!, refresh)
  expect(attempts).toBe(2)
  console.log(JSON.stringify({ scenario: 'refresh-retry', attempts, selected: ids[0] }))
})

test('只读撤权后刷新失败保留当前画布，恢复权限后重试不产生写入', async ({ page }) => {
  const fixture = getFixture()
  const { workspace, ids } = await seedWorkspace(fixture, '档案权限控制', 2)
  const viewer = await createSessionAccount(
    fixture.services.apiBase,
    'ic-canvas-archive-viewer@example.test',
    '档案只读验收',
  )
  await inviteMember(fixture.services.apiBase, fixture.account.cookie, workspace, viewer.email, 'viewer')
  await signInAs(page, fixture, viewer)
  const requests = recordCanvasRequests(page, workspace)
  await openWorkspace(page, fixture, workspace, ids[0]!)
  await expect(page.getByTestId('canvas-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('canvas-name-input')).toBeDisabled()
  await expect(page.getByTestId('canvas-save-button')).toBeDisabled()
  await expect(page.getByTestId('archive-file-input')).toBeDisabled()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', ids[0]!)

  await removeMember(fixture.services.apiBase, fixture.account.cookie, workspace, viewer.userId)
  const refresh = page.getByTestId('canvas-refresh-button')
  await refresh.focus()
  await refresh.press('Enter')
  const error = page.getByTestId('canvas-list-error')
  await expect(error).toBeVisible()
  await expect(refresh).toBeFocused()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', ids[0]!)

  await assignMemberByEmail(fixture.services.apiBase, workspace, viewer.email, 'viewer')
  const restored = page.waitForResponse((response) => {
    return (
      new URL(response.url()).pathname === browserCanvasPath(workspace, '/canvases') &&
      response.request().method() === 'GET' &&
      response.status() === 200
    )
  })
  await refresh.press('Enter')
  await restored
  await expectListRecovered(page, ids[0]!, refresh)
  expect(requests.every((request) => request.startsWith('GET '))).toBe(true)
  const listed = await permissionApiRequest(fixture.services.apiBase, canvasesPath(workspace), {
    cookie: viewer.cookie,
  })
  expect(listed.body.canvases).toHaveLength(2)
  console.log(JSON.stringify({ scenario: 'readonly-revoke-restore', requests, mirroredCanvases: 2 }))
})

test('390/820/1440 明暗主题正式入口保持列表、详情与选择且不新增请求', async ({ page }) => {
  const fixture = getFixture()
  const screenshotDir = resolve(root, '.cache/ic-canvas-archive-1229/final/screens')
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const requests = recordCanvasRequests(page, fixture.workspaceId)
  await openLibrary(page, fixture)
  const selected = fixture.canvases[1]!
  const selectedItem = canvasItem(page, selected.id)
  await selectedItem.click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', selected.id)
  await expect(selectedItem).toHaveAttribute('aria-current', 'true')
  const requestsAfterSelection = requests.length

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const width of [390, 820, 1440] as const) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await showDetailPane(page)
      await expect(page.getByTestId('canvas-detail')).toBeInViewport()
      await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', selected.id)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
        true,
      )
      await page.screenshot({ path: resolve(screenshotDir, 'detail-' + width + '-' + theme + '.png') })

      await showLibraryPane(page)
      await expect(selectedItem).toBeInViewport()
      await expect(selectedItem).toHaveAttribute('aria-current', 'true')
      await page.screenshot({ path: resolve(screenshotDir, 'library-' + width + '-' + theme + '.png') })
    }
  }
  expect(requests.length).toBe(requestsAfterSelection)
  console.log(
    JSON.stringify({
      scenario: 'responsive-theme-matrix',
      widths: [390, 820, 1440],
      themes: ['light', 'dark'],
      selected: selected.id,
      requestsAfterSelection,
      requestsDuringMatrix: requests.length - requestsAfterSelection,
    }),
  )
})
