import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  acceptInvitation,
} from './support/permissions-web-api.mts'
import {
  captureThemes,
  checkCutRoom,
  checkInterrupt,
  captureEntry,
  recordInteraction,
} from './support/ui-005-evidence.mts'
import { initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import { generateProxyBytes } from './support/editor-web-media.mts'
import { blockExternal } from './support/identity-web-support.mts'

test.use({ trace: 'off', video: 'on', viewport: { width: 1440, height: 900 } })

let services: EditorWebServices
test.beforeAll(async () => {
  services = await startEditorWebServices({ sourceBytes: await generateProxyBytes({ durationSeconds: 2 }) })
})
test.afterAll(async () => {
  await services?.close()
})

async function openProject(
  page: Page,
  path = '',
  cookie = services.cookie,
  workspaceId = services.workspaceId,
) {
  const { webBase, projectId } = services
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

async function checkTimelineZoomAndSnap(page: Page) {
  const timeline = page.getByRole('region', { name: '工程时间轴' })
  const cursor = page.getByRole('slider', { name: '工程播放头' })
  await timeline.scrollIntoViewIfNeeded()
  await page.screenshot({ path: '../../.cache/ui005/timeline.png' })
  await expect(page.getByTestId('editor-preview-stage')).toHaveAttribute('data-frame', '1')
  const baseTrackWidth = (await cursor.boundingBox())?.width ?? 0
  expect(baseTrackWidth).toBeGreaterThan(0)
  await expect(timeline.getByText('100%', { exact: true })).toBeVisible()
  await timeline.getByRole('button', { name: '放大时间轴' }).click()
  await expect(timeline.getByText('200%', { exact: true })).toBeVisible()
  expect((await cursor.boundingBox())?.width ?? 0).toBeGreaterThan(baseTrackWidth * 1.9)
  await expect(cursor).toHaveValue('1')
  await timeline.getByRole('button', { name: '缩小时间轴' }).click()
  await expect(timeline.getByText('100%', { exact: true })).toBeVisible()
  expect((await cursor.boundingBox())?.width ?? 0).toBeCloseTo(baseTrackWidth, 0)
  const asset = page.getByRole('button', { name: '插入 首秒替换图' })
  await asset.dragTo(timeline.locator('[data-track="picture"]'))
  await expect(page.getByTestId('editor-replacement-from')).toHaveValue('30')
  await expect(page.getByTestId('editor-replacement-to')).toHaveValue('60')
  await timeline.screenshot({ path: '../../.cache/ui005/track.png' })
  return { timeline, cursor, asset }
}

async function checkThemePersistence(page: Page, timeline: Locator, cursor: Locator) {
  await captureThemes(page, timeline, 'editor')
  await expect(page.getByTestId('editor-replacement-from')).toHaveValue('30')
  const toggle = page.getByTestId('theme-toggle')
  for (const preference of ['light', 'dark', 'system']) {
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('data-theme-preference', preference)
    await expect(cursor).toHaveValue('1')
    await expect(page.getByTestId('editor-replacement-to')).toHaveValue('60')
  }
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
  const first = modules.getByRole('link').first()
  await captureEntry(page, 'home')
  await first.hover()
  await expect
    .poll(() => first.evaluate((el) => getComputedStyle(el.lastElementChild!).transform))
    .not.toBe('none')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect
    .poll(() => first.evaluate((el) => getComputedStyle(el.lastElementChild!).transform))
    .toBe('none')
  await captureThemes(page, page.getByRole('region', { name: 'CY 创作工作台' }), 'home')
  await expect(page.getByTestId('detail-frame-jobs-link').first()).toHaveAttribute('href', /studio=1/u)
  await modules.getByRole('link').first().press('Enter')
  await expect(page.getByTestId('editor-source-select')).toHaveValue(services.sourceAssetId)
  expect(blocked).toEqual([])
})

test('UI-005 工程剪辑按帧定位、拖入素材吸附、保存并回看历史', async ({ page }) => {
  const blocked = await openProject(page, 'editor')
  await expect(page.getByTestId('editor-source-select')).toHaveValue(services.sourceAssetId)
  await page.route(
    '**/assets/*/versions/*/preview',
    (route) => route.fulfill({ status: 503, json: { message: '预览暂不可用' } }),
    { times: 1 },
  )
  await initializeRevisionZero(page)
  await expect(page.getByTestId('editor-preview-error')).toBeVisible()
  await expect(page.getByRole('slider', { name: '工程播放头' })).toBeDisabled()
  await page.getByTestId('editor-preview-ensure').click()
  await waitReadyPreview(page)
  await checkCutRoom(page)
  await checkInterrupt(page)
  await recordInteraction(page, () => checkPanels(page))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const grip = page.getByRole('separator', { name: '调整工程素材宽度' })
  await grip.press('ArrowRight')
  await grip.press('ArrowRight')
  await recordInteraction(page, () => checkPanels(page))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const cursor = page.getByRole('slider', { name: '工程播放头' })
  await expect(cursor).toBeVisible()
  await cursor.press('ArrowRight')
  await expect(cursor).toBeFocused()
  const seconds = await page
    .getByTestId('editor-preview-video')
    .evaluate((el) => (el as HTMLVideoElement).currentTime)
  expect(seconds).toBeCloseTo(1 / 30, 5)
  const { timeline, cursor: frameCursor, asset } = await checkTimelineZoomAndSnap(page)
  await checkThemePersistence(page, timeline, frameCursor)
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
  const params = page.getByRole('region', { name: '剪辑参数与修订' })
  const paramsGrip = page.getByRole('separator', { name: '调整剪辑参数与修订宽度' })
  await paramsGrip.press('Home')
  await expect(paramsGrip).toHaveAttribute('aria-valuenow', '228')
  await paramsGrip.press('ArrowLeft')
  await expect(paramsGrip).toHaveAttribute('aria-valuenow', '238')
  await paramsGrip.hover()
  const paramsBox = await paramsGrip.boundingBox()
  if (!paramsBox) throw new Error('参数面板不可见')
  await page.mouse.down()
  await page.mouse.move(paramsBox.x - 42, paramsBox.y + 48, { steps: 6 })
  await page.mouse.up()
  expect(Number(await paramsGrip.getAttribute('aria-valuenow'))).toBeGreaterThan(258)
  await page.getByRole('button', { name: '折叠剪辑参数与修订' }).click()
  await expect(page.getByTestId('editor-replacement-from')).toBeHidden()
  await page.getByRole('button', { name: '展开剪辑参数与修订' }).press('Enter')
  await expect(params.getByRole('button', { name: '折叠剪辑参数与修订' })).toBeVisible()
  await paramsGrip.press('Home')
  await expect(paramsGrip).toHaveAttribute('aria-valuenow', '228')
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

test('UI-005 空工作空间不提供无归属的创作入口', async ({ page }) => {
  const { apiBase, email, cookie } = services
  const id = await createWorkspace(apiBase, email, '空的创作空间')
  await grantEntitlement(apiBase, cookie, id, 'cy')
  const blocked = await openProject(page, '', cookie, id)
  const start = page.getByRole('region', { name: 'CY 创作工作台' })
  await expect(start).toContainText('暂无可用项目')
  await expect(start.getByRole('navigation')).toHaveCount(0)
  await start.screenshot({ path: '../../.cache/ui005/empty.png' })
  expect(blocked).toEqual([])
})

test('UI-005 只读成员查看工程和旧诊断时不获得写权限', async ({ page }) => {
  const { apiBase, cookie, workspaceId, webBase, projectId } = services
  const viewer = await createSessionAccount(apiBase, 'ui005-viewer@example.test', '剪辑审阅者')
  const invitation = await inviteMember(apiBase, cookie, workspaceId, viewer.email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitation)
  const blocked = await openProject(page, '', viewer.cookie)
  const start = page.getByRole('region', { name: 'CY 创作工作台' })
  await expect(start).toContainText('只读')
  await start.getByRole('link', { name: /查看工程/u }).click()
  await expect(page.getByTestId('editor-workspace')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('editor-save')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '工程素材' })).toHaveCount(0)
  const writes: string[] = []
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method()) && new URL(request.url()).pathname.startsWith('/api/'))
      writes.push(request.method())
  })
  await page.goto(webBase + '/workbench/cy/projects/' + projectId + '/frame-jobs?workspaceId=' + workspaceId)
  await expect(page.getByTestId('frame-jobs-permission')).toHaveAttribute('data-can-write', 'false')
  await page.getByTestId('frame-studio-mode-toggle').click()
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  const history = page.getByRole('region', { name: '取帧记录与视频来源' })
  await expect(history.getByRole('heading', { name: '取帧记录' })).toBeVisible()
  await expect(history.getByRole('combobox', { name: '项目视频' })).toBeVisible()
  await expect(history.getByRole('button', { name: '核对版本' })).toBeDisabled()
  await expect(page.getByTestId('studio-source-file')).toHaveCount(0)
  await expect(page.getByTestId('studio-start-upload')).toHaveCount(0)
  await expect(page.getByTestId('studio-attach-current')).toHaveCount(0)
  await expect(history.locator('input[type="file"]')).toHaveCount(0)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
