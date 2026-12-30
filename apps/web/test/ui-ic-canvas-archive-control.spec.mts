import { expect, test } from '@playwright/test'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import {
  browserCanvasPath,
  canvasItem,
  canvasPath,
  doubleSubmit,
  frames,
  openLibrary,
  openWorkspace,
  registerArchiveSuite,
  seedWorkspace,
  wait,
} from './support/ui-ic-canvas-archive-fixture.mts'

const getFixture = registerArchiveSuite({
  email: 'ic-canvas-archive@example.test',
  accountName: '画布档案验收',
  workspaceName: '画布档案工作空间',
  canvasCount: 28,
  canvasName: (index) => `长列表作品 ${String(index).padStart(2, '0')}`,
})

test('长列表选择低位画布后保留选中项、滚动位置与键盘焦点', async ({ page }) => {
  const fixture = getFixture()
  await openLibrary(page, fixture)
  const scroller = page.getByRole('complementary', { name: '画布浏览与工具' })
  const target = canvasItem(page, fixture.canvases.at(-1)!.id)
  await target.scrollIntoViewIfNeeded()
  await target.focus()
  const before = await scroller.evaluate((el) => el.scrollTop)
  await target.press('Enter')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute(
    'data-canvas-id',
    fixture.canvases.at(-1)!.id,
  )
  await expect(target).toHaveAttribute('aria-current', 'true')
  const after = await scroller.evaluate((el) => el.scrollTop)
  console.log(JSON.stringify({ before, after, canvasId: fixture.canvases.at(-1)!.id }))
  expect(after).toBeGreaterThanOrEqual(before - 4)
  await expect(target).toBeInViewport()
  await expect(target).toBeFocused()
})

test('切换画布后不显示上一画布的导出回执', async ({ page }) => {
  const fixture = getFixture()
  await openLibrary(page, fixture)
  const exportButton = page.getByTestId('archive-export-button')
  const exportStatus = page.getByTestId('archive-export-status')
  const download = page.waitForEvent('download')
  await exportButton.click()
  await download
  await expect(exportStatus).toHaveAttribute('data-state', 'success')
  await expect(exportStatus).toContainText(fixture.canvases[0]!.id)

  await canvasItem(page, fixture.canvases[1]!.id).click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', fixture.canvases[1]!.id)
  await expect(exportStatus).toHaveText('')
  await expect(exportStatus).not.toContainText(fixture.canvases[0]!.id)
})

test('键盘导出完成后焦点回到导出按钮', async ({ page }) => {
  const fixture = getFixture()
  await openLibrary(page, fixture)
  const exportButton = page.getByTestId('archive-export-button')
  const download = page.waitForEvent('download')
  await exportButton.focus()
  await exportButton.press('Enter')
  await download
  await expect(page.getByTestId('archive-export-status')).toHaveAttribute('data-state', 'success')
  await expect(exportButton).toBeFocused()
})

test('迟到选择与重复选择保持最新画布，重开后仍选中', async ({ page }) => {
  const fixture = getFixture()
  await openLibrary(page, fixture)
  const slow = fixture.canvases[1]!
  const fast = fixture.canvases[2]!
  const slowPath = new URL(
    browserCanvasPath(fixture.workspaceId, '/canvases/' + slow.id),
    fixture.services.webBase,
  ).pathname
  const slowUrl = fixture.services.webBase + slowPath
  const slowItem = canvasItem(page, slow.id)
  const fastItem = canvasItem(page, fast.id)
  let release!: () => void
  const hold = new Promise<void>((resolveHold) => {
    release = resolveHold
  })
  let slowReads = 0
  await page.route(slowUrl, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    slowReads += 1
    await hold
    await route.continue()
  })
  const slowRequest = page.waitForRequest((request) => new URL(request.url()).pathname === slowPath)
  await doubleSubmit(slowItem)
  await slowRequest
  await fastItem.click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', fast.id)
  await expect(fastItem).toHaveAttribute('aria-current', 'true')
  const slowResponse = page.waitForResponse((response) => new URL(response.url()).pathname === slowPath)
  release()
  await (await slowResponse).finished()
  await frames(page)
  expect(slowReads).toBe(1)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', fast.id)
  await expect(fastItem).toHaveAttribute('aria-current', 'true')
  expect(new URL(page.url()).searchParams.get('canvasId')).toBe(fast.id)

  await page.reload()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', fast.id)
  await expect(canvasItem(page, fast.id)).toHaveAttribute('aria-current', 'true')
  console.log(JSON.stringify({ scenario: 'late-selection', slowReads, selectedAfterReopen: fast.id }))
})

test('重命名失败保留输入，重复提交只写一次，重试落库且回焦', async ({ page }) => {
  const fixture = getFixture()
  const { workspace, ids } = await seedWorkspace(fixture, '档案重命名控制', 1)
  const id = ids[0]!
  await openWorkspace(page, fixture, workspace, id)
  let attempts = 0
  await page.route(
    fixture.services.webBase + browserCanvasPath(workspace, '/canvases/' + id),
    async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      attempts += 1
      await wait(60)
      if (attempts === 1) {
        return route.fulfill({
          status: 503,
          json: { code: 'SYNTHETIC_RENAME_UNAVAILABLE', message: '重命名暂不可用' },
        })
      }
      return route.continue()
    },
  )
  const input = page.getByTestId('canvas-name-input')
  const button = page.getByTestId('canvas-rename-button')
  const status = page.getByTestId('canvas-action-status')
  await input.fill('失败后可重命名')
  await doubleSubmit(button)
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(status).toContainText('重命名暂不可用')
  await expect(button).toBeFocused()
  expect(attempts).toBe(1)
  const unchanged = await permissionApiRequest(fixture.services.apiBase, canvasPath(workspace, id), {
    cookie: fixture.account.cookie,
  })
  expect(unchanged.body.canvas).toMatchObject({ name: '档案重命名控制 画布 1', version: 1 })

  await button.press('Enter')
  await expect(status).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('失败后可重命名')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '2')
  expect(attempts).toBe(2)
  console.log(JSON.stringify({ scenario: 'rename-retry', attempts, storedVersion: 2 }))
})

test('保存失败保留输入，重复提交只写一次，重试落库且回焦', async ({ page }) => {
  const fixture = getFixture()
  const { workspace, ids } = await seedWorkspace(fixture, '档案保存控制', 1)
  const id = ids[0]!
  await openWorkspace(page, fixture, workspace, id)
  const path = '/canvases/' + id + '/document'
  let attempts = 0
  await page.route(fixture.services.webBase + browserCanvasPath(workspace, path), async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    attempts += 1
    await wait(60)
    if (attempts === 1) {
      return route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_SAVE_UNAVAILABLE', message: '保存暂不可用' },
      })
    }
    return route.continue()
  })
  const input = page.getByTestId('canvas-viewport-k')
  const button = page.getByTestId('canvas-save-button')
  const status = page.getByTestId('canvas-action-status')
  await input.fill('0.5')
  await doubleSubmit(button)
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(status).toContainText('保存暂不可用')
  await expect(button).toBeFocused()
  await expect(input).toHaveValue('0.5')
  expect(attempts).toBe(1)

  await button.press('Enter')
  await expect(status).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '2')
  await expect(button).toBeFocused()
  expect(attempts).toBe(2)
  const stored = await permissionApiRequest(fixture.services.apiBase, canvasPath(workspace, id), {
    cookie: fixture.account.cookie,
  })
  const canvas = stored.body.canvas as { version: number; document: { viewport: { k: number } } }
  expect(canvas.version).toBe(2)
  expect(canvas.document.viewport.k).toBe(0.5)
  console.log(
    JSON.stringify({
      scenario: 'save-retry',
      attempts,
      storedVersion: canvas.version,
      storedViewportK: canvas.document.viewport.k,
    }),
  )
})
