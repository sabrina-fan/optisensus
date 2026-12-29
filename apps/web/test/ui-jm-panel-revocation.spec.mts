import { createHash } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'

test.use({ reducedMotion: 'reduce', actionTimeout: 10000 })

let services: NarrationWebServices
const archiveKey = 'jm-panel-synthetic-archive'
const title = '面板隔离合成草稿'
const sections = ['narration-delivery-section', 'narration-drafts-section']
const session = '/api/workbench'

test.beforeAll(async () => {
  services = await startNarrationWebServices({ screenshotDir: test.info().outputPath('fixture') })
  const { apiBase, workspaceId, projectId, ownerCookie } = services
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/jm/projects/' + projectId
  const bytes = Buffer.from('synthetic-jm-panel')
  const item = {
    itemKey: 'item-1-final',
    kind: 'final',
    fileName: 'final.mp4',
    contentType: 'video/mp4',
    byteSize: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    contentBase64: bytes.toString('base64'),
  }
  const archive = await permissionApiRequest(apiBase, base + '/deliveries', {
    method: 'POST',
    cookie: ownerCookie,
    body: { archiveDate: '2026-12-28', archiveKey, items: [item] },
  })
  expect(archive.status, archive.text).toBe(201)
  const draft = await permissionApiRequest(apiBase, base + '/drafts', {
    method: 'POST',
    cookie: ownerCookie,
    body: { title, text: '仅在原授权下显示', references: [] },
  })
  expect(draft.status, draft.text).toBe(201)
})
test.afterAll(async () => services?.close())

async function toggle(page: Page, id: string) {
  await page.getByTestId(id).locator(':scope > summary').press('Enter')
}

async function openStudio(page: Page) {
  const { webBase, workspaceId, projectId, ownerCookie } = services
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked, [services.assetsBase])
  await login(page, webBase, ownerCookie)
  const reads: string[] = []
  const writes: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET') writes.push(request.method() + ' ' + path)
    else if (path.startsWith('/api/')) reads.push(path)
  })
  await page.goto(webBase + '/workbench/jm/projects/' + projectId + '/narration?workspaceId=' + workspaceId, {
    waitUntil: 'networkidle',
  })
  await waitNarrationPage(page, services, true)
  const initial = reads.slice()
  const sessions = initial.filter((path) => path === session).length
  console.log('首屏', initial.length, '会话', sessions)
  expect(initial.filter((path) => /\/(deliveries|drafts|assets)(?:\/|$)/u.test(path))).toEqual([])
  expect(initial.length).toBeLessThanOrEqual(8)
  expect(sessions).toBeGreaterThan(0)
  expect(sessions).toBeLessThanOrEqual(2)
  for (const id of sections) {
    await expect(page.getByTestId(id)).toHaveJSProperty('open', false)
    await toggle(page, id)
    if (id === 'narration-delivery-section') {
      await expect(page.getByTestId('delivery-archive-item')).toContainText(archiveKey)
      expect(reads.slice(initial.length)).toHaveLength(1)
    }
  }
  await expect(page.getByTestId('delivery-archive-item')).toContainText(archiveKey)
  await expect(page.getByTestId('draft-current-title')).toHaveText(title)
  for (const id of ['delivery-submit', 'draft-save']) await expect(page.getByTestId(id)).toBeEnabled()
  const loaded = reads.length
  expect(loaded - initial.length).toBe(4)
  for (const id of sections) await toggle(page, id)
  for (const suffix of ['/deliveries', '/drafts', '/assets']) {
    expect(reads.filter((path) => path.endsWith(suffix))).toHaveLength(1)
  }
  expect(reads.filter((path) => path.includes('/drafts/'))).toHaveLength(1)
  return { reads, writes, blocked, loaded }
}

async function wake(page: Page, status: number) {
  const response = page.waitForResponse(services.webBase + session)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect((await response).status()).toBe(status)
}

async function checkRecovery(page: Page, notice: Locator, reload: Locator) {
  await expect(reload).toBeFocused()
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 820, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(notice).toBeInViewport()
      await expect(reload).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: test.info().outputPath(viewport.width + '-' + colorScheme + '.png') })
    }
  }
}

for (const { status, heading, action, canWriteAfterReload } of [
  { status: 403, heading: '无法访问此项目', action: '重新检查权限', canWriteAfterReload: true },
  { status: 200, heading: '登录账号已切换', action: '按当前账号重新加载', canWriteAfterReload: false },
]) {
  test('JM 独立制作台' + heading + '后交付和草稿不得重展或自动恢复', async ({ page }) => {
    const { reads, writes, blocked, loaded } = await openStudio(page)
    if (status === 403)
      await page.route(
        services.webBase + session,
        (route) => route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } }),
        { times: 1 },
      )
    else await login(page, services.webBase, services.viewerCookie)
    await wake(page, status)
    const notice = page.getByRole('heading', { name: heading })
    await expect(notice).toBeVisible()
    await expect(page.getByTestId('narration-task-script')).toHaveCount(0)
    for (const id of sections) {
      if (await page.getByTestId(id).count()) await toggle(page, id)
    }
    const reload = page.getByRole('button', { name: action })
    await checkRecovery(page, notice, reload)
    for (const id of ['delivery-archive-item', 'draft-current-title', 'delivery-submit', 'draft-save']) {
      const item = page.getByTestId(id)
      await expect(item).toHaveCount(0)
    }
    const panels = page.locator(
      '[data-testid="narration-delivery-section"], [data-testid="narration-drafts-section"]',
    )
    await expect(panels).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText(title)
    await expect(page.locator('body')).not.toContainText(archiveKey)
    expect(reads.slice(loaded)).toEqual([session])
    await login(page, services.webBase, services.ownerCookie)
    await wake(page, 200)
    await expect(page.locator('.os-user')).toHaveAttribute(
      'aria-label',
      '当前登录账号：JM-001 所有者，' + services.email,
    )
    await expect(notice).toBeVisible()
    await expect(panels).toHaveCount(0)
    await expect(page.getByTestId('narration-task-script')).toHaveCount(0)
    console.log({ loaded, total: reads.length, writes, blocked })
    expect(reads.slice(loaded)).toEqual([session, session])
    if (!canWriteAfterReload) await login(page, services.webBase, services.viewerCookie)
    await reload.press('Enter')
    await waitNarrationPage(page, services, canWriteAfterReload)
    for (const id of sections) await toggle(page, id)
    await expect(page.getByTestId('delivery-archive-item')).toContainText(archiveKey)
    await expect(page.getByTestId('draft-current-title')).toHaveText(title)
    for (const id of ['draft-save', 'delivery-submit']) {
      await expect(page.getByTestId(id)).toBeEnabled({ enabled: canWriteAfterReload })
    }
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  })
}

test('JM 同项目开合、取消离页及临时复核异常保留未保存输入且不重读面板', async ({ page }) => {
  const { reads, writes, blocked, loaded } = await openStudio(page)
  const script = page.getByTestId('narration-task-script')
  const draft = page.getByTestId('draft-title')
  await script.fill('尚未提交的口播')
  await toggle(page, 'narration-drafts-section')
  await draft.fill('离线面板未存标题')
  await toggle(page, 'narration-drafts-section')
  const dialog = page.waitForEvent('dialog')
  const leaving = page.getByTestId('back-to-workbench').press('Enter')
  const warning = await dialog
  await warning.dismiss()
  await leaving
  expect(warning.type()).toBe('beforeunload')
  await expect(script).toHaveValue('尚未提交的口播')
  await page.route(services.webBase + session, (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  })
  await wake(page, 503)
  const retry = page.getByRole('button', { name: '重新检查账号' })
  await expect(retry).toBeVisible()
  await expect(script).toHaveValue('尚未提交的口播')
  await wake(page, 200)
  await expect(retry).toHaveCount(0)
  await expect(script).toHaveValue('尚未提交的口播')
  for (const id of sections) await toggle(page, id)
  await expect(draft).toHaveValue('离线面板未存标题')
  await expect(page.getByTestId('delivery-archive-item')).toContainText(archiveKey)
  await expect(page.getByTestId('draft-save')).toBeEnabled()
  expect(reads.slice(loaded)).toEqual([session, session])
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
