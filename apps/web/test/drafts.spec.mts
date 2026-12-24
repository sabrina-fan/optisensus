import { expect, test } from '@playwright/test'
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
