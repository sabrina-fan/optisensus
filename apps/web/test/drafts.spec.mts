import { expect, test } from '@playwright/test'
import { openIcCanvasTool } from './support/panel-navigation.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { createProject } from './support/permissions-web-api.mts'
import { prepareDraftWebData, type DraftWebContext } from './support/drafts-web-fixtures.mts'
import { verifyAuthorizationExpiry } from './support/drafts-web-expiry-scenario.mts'
import {
  verifyOfflineHistoryAndPublish,
  verifyPendingReconcile,
} from './support/drafts-web-offline-scenarios.mts'
import { verifyReselectRecovery } from './support/drafts-web-reselect-scenario.mts'
import { verifyViewerReadOnly } from './support/drafts-web-viewer-scenario.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

test.describe.configure({ mode: 'serial' })

let services: WebServices
let data: WebPermissionData
let context: DraftWebContext

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  const drafts = await prepareDraftWebData(services, data)
  context = { services, data, drafts }
})

test.afterAll(async () => {
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('ENG-OFF 断开中台保存文字与已持有引用并浏览历史版本，恢复后可发布渲染', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyOfflineHistoryAndPublish(page, context)
})

test('ENG-OFF 未确认引用不发布渲染，恢复后经 Outbox 幂等补登并可发布渲染', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyPendingReconcile(page, context)
})

test('ENG-OFF 授权过期暂停播放与下载且不申请短时授权，重新授权后恢复', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyAuthorizationExpiry(page, context)
})

test('ENG-OFF 待删除素材提示重新选择且不进入渲染，替换后保存新版本可发布渲染', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyReselectRecovery(page, context)
})

test('ENG-OFF 只读成员可读草稿与版本，所有写入控件禁用', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyViewerReadOnly(page, context)
})

test('ENG-OFF 首开加载期间输入的标题与正文保留，切换项目不沿用', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  const workspaceId = data.workspaces.ic
  const owner = data.accounts.ic
  await createProject(services.apiBase, owner.cookie, workspaceId, 'ic', '草稿隔离项目')
  await loginBrowserAccount(page, services.webBase, owner.email)
  let release!: () => void
  const load = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    services.webBase + '/api/workbench/**/drafts',
    async (route) => {
      await load
      await route.continue()
    },
    { times: 1 },
  )
  const title = page.getByTestId('draft-title')
  const text = page.getByTestId('draft-text')
  const loading = page.getByTestId('draft-loading')
  try {
    await openIcCanvasTool(page, services.webBase, workspaceId, '离线草稿')
    await expect(loading).toBeVisible()
    await title.fill('首开即写的合成草稿', { timeout: 5000 })
    await text.fill('读取期间输入的正文')
    await page.getByTestId('draft-save').click()
    await expect(page.getByTestId('draft-notice')).toContainText('本次未保存')
  } finally {
    release()
    await expect(loading).toBeHidden()
  }
  await expect(title).toHaveValue('首开即写的合成草稿')
  await expect(text).toHaveValue('读取期间输入的正文')
  await page.getByTestId('draft-save').click()
  await expect(page.getByTestId('draft-current-title')).toHaveText('首开即写的合成草稿')
  await expect(page.getByTestId('draft-item')).toHaveCount(1)
  await title.fill('仅当前项目可见')
  await text.fill('不应带入新项目')
  const projects = page.getByTestId('draft-project-select')
  const first = await projects.inputValue()
  await projects.selectOption({ index: 1 })
  await expect(projects).not.toHaveValue(first)
  await expect(title).toHaveValue('')
  await expect(text).toHaveValue('')
  await expect(page.getByTestId('draft-detail')).toHaveCount(0)
})
