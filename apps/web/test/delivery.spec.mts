import { expect, test } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  deliveryWorkbenchCases,
  verifyPartialFailureAndRetry,
  verifyWorkbenchArchive,
} from './support/delivery-web-scenarios.mts'
import { verifyViewerReadOnly } from './support/delivery-web-viewer.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

test.describe.configure({ mode: 'serial' })

let services: WebServices
let data: WebPermissionData
let viewer: SessionAccount

const viewerEmail = 'delivery-viewer@example.test'

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  viewer = await createSessionAccount(services.apiBase, viewerEmail, '合成交付只读用户')
  const invitationId = await inviteMember(
    services.apiBase,
    data.accounts.ic.cookie,
    data.workspaces.ic,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitationId)
})

test.afterAll(async () => {
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web 与模拟对象存储').toEqual([])
})

test('三类工作台内置交付入口：按日期归档、校验摘要与浏览器显式下载清单', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  for (const entry of deliveryWorkbenchCases(data)) {
    await verifyWorkbenchArchive({ services, data }, page, entry)
  }
})

test('部分上传失败仅补传失败项、重试幂等并按过期授权续签同一归档资产', async ({ page }) => {
  const assetsOrigin = new URL(services.assets.url).origin
  await blockExternal(page, services.webBase, services.blocked, [assetsOrigin])
  await loginBrowserAccount(page, services.webBase, data.accounts.ic.email)
  await verifyPartialFailureAndRetry({ services, data }, page)
})

test('只读角色可查看与授权下载，不能创建、补传或跨工作台访问', async ({ page }) => {
  const assetsOrigin = new URL(services.assets.url).origin
  await blockExternal(page, services.webBase, services.blocked, [assetsOrigin])
  await loginBrowserAccount(page, services.webBase, viewerEmail)
  await verifyViewerReadOnly({ services, data }, page)
})
