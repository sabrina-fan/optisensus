import { captureThemes, recordInteraction } from './support/ui-005-evidence.mts'
import { initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'

test.use({ trace: 'off', video: 'on', viewport: { width: 1440, height: 900 } })

let services: EditorWebServices
test.beforeAll(async () => {
  services = await startEditorWebServices()
})
test.afterAll(async () => {
  await services?.close()
})

async function openProject(page: Page, path = '') {
  const { webBase, cookie, workspaceId, projectId } = services
  const blocked: string[] = []
  await blockExternal(
    page,
    webBase,
    blocked,
    [services.platform.url, services.simulator.url].map((url) => new URL(url).origin),
  )
  const separator = cookie.indexOf('=')
  await page.context().addCookies([
    {
      name: cookie.slice(0, separator),
      value: cookie.slice(separator + 1).split(';')[0]!,
      url: webBase,
    },
  ])
  const route = path ? '/projects/' + encodeURIComponent(projectId) + '/' + path : ''
  await page.goto(webBase + '/workbench/cy' + route + '?' + new URLSearchParams({ workspaceId }))
  return blocked
}

test('UI-005 创作模块按原序进入当前工作空间的项目', async ({ page }) => {
  const blocked = await openProject(page)
  const modules = page.getByRole('navigation', { name: '创作模块' })
  await expect(modules.getByRole('link')).toHaveText([/工程剪辑/u, /代码动画/u, /图书剪辑/u])
  await expect(page.getByText(/独立自动剪辑|即梦数字人|短剧工作室|对标查找/u)).toHaveCount(0)
  for (const [i, tool] of ['editor', 'animation', 'books'].entries()) {
    const link = modules.getByRole('link').nth(i)
    await expect(link).toHaveAttribute(
      'href',
      '/workbench/cy/projects/' + services.projectId + '/' + tool + '?workspaceId=' + services.workspaceId,
    )
  }
  await captureThemes(page, page.getByRole('region', { name: 'CY 创作工作台' }), 'home')
  await expect(page.getByTestId('detail-frame-jobs-link').first()).toHaveAttribute('href', /studio=1/u)
  await modules.getByRole('link').first().press('Enter')
  await expect(page.getByTestId('editor-source-select')).toHaveValue(services.sourceAssetId)
  expect(blocked).toEqual([])
})

test('UI-005 工程剪辑按帧定位、拖入素材吸附、保存并回看历史', async ({ page }) => {
  const blocked = await openProject(page, 'editor')
  await expect(page.getByTestId('editor-source-select')).toHaveValue(services.sourceAssetId)
  await initializeRevisionZero(page)
  await waitReadyPreview(page)
  await recordInteraction(page, () => checkPanels(page))
  const cursor = page.getByRole('slider', { name: '工程播放头' })
  await expect(cursor).toBeVisible()
  await cursor.press('ArrowRight')
  await page.getByRole('region', { name: '工程时间轴' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: '../../.cache/ui005/timeline.png' })
  await expect(page.getByTestId('editor-preview-stage')).toHaveAttribute('data-frame', '1')
  await page.getByRole('button', { name: '放大时间轴' }).click()
  await expect(cursor).toHaveValue('1')
  await page.getByRole('button', { name: '缩小时间轴' }).click()
  const track = page.getByRole('region', { name: '工程时间轴' })
  const asset = page.getByRole('button', { name: '插入 首秒替换图' })
  await asset.dragTo(track.locator('[data-track="picture"]'))
  await expect(page.getByTestId('editor-replacement-from')).toHaveValue('30')
  await expect(page.getByTestId('editor-replacement-to')).toHaveValue('60')
  await page.getByRole('region', { name: '工程时间轴' }).screenshot({ path: '../../.cache/ui005/track.png' })
  await captureThemes(page, track, 'editor')
  await expect(page.getByTestId('editor-replacement-from')).toHaveValue('30')
  await page.getByRole('link', { name: '工程交接', exact: true }).click()
  await expect(page.getByTestId('editor-handoff-panel')).toBeFocused()
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
  await page.getByTestId('editor-history-select').last().click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
  await expect(asset).toHaveCount(0)
  expect(blocked).toEqual([])
})

async function checkPanels(page: Page) {
  const grip = page.getByRole('separator', { name: '调整工程素材宽度' })
  await expect(grip).toBeVisible()
  await grip.press('ArrowRight')
  await expect(grip).toHaveAttribute('aria-valuenow', '210')
  await grip.hover()
  await page.mouse.down()
  const box = await grip.boundingBox()
  if (!box) throw new Error('素材面板不可见')
  await page.mouse.move(box.x + 42, box.y + 48, { steps: 6 })
  await page.mouse.up()
  expect(Number(await grip.getAttribute('aria-valuenow'))).toBeGreaterThan(230)
  await page.getByRole('button', { name: '折叠工程素材' }).click()
  await expect(grip).toHaveCount(0)
  await page.getByRole('button', { name: '展开工程素材' }).press('Enter')
  await grip.press('Home')
  await expect(grip).toHaveAttribute('aria-valuenow', '180')
  const cursor = page.getByRole('slider', { name: '工程播放头' })
  await cursor.scrollIntoViewIfNeeded()
  const rect = await cursor.boundingBox()
  if (!rect) throw new Error('播放头不可见')
  await page.mouse.move(rect.x + 8, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width * 0.8, rect.y + 12, { steps: 8 })
  expect(Number(await cursor.inputValue())).toBeGreaterThan(35)
  await page.mouse.move(rect.x + rect.width * 0.25, rect.y + 12, { steps: 6 })
  await page.mouse.up()
  expect(Number(await cursor.inputValue())).toBeLessThan(20)
  await cursor.press('Home')
}

test('UI-005 动画配方与快照队列独立于工程时间轴', async ({ page }) => {
  const blocked = await openProject(page, 'animation')
  await expect(page.getByTestId('animation-recipe-panel')).toBeVisible()
  await page.getByRole('button', { name: '折叠快照与渲染' }).click({ timeout: 5000 })
  await expect(page.getByTestId('animation-snapshot-panel')).toBeHidden()
  await page.getByRole('button', { name: '展开快照与渲染' }).press('Enter')
  await page.getByTestId('animation-refresh').click()
  await expect(page.getByRole('region', { name: '工程时间轴' })).toHaveCount(0)
  await captureThemes(page, page.getByTestId('animation-recipe-panel'), 'animation')
  expect(blocked).toEqual([])
})
