import { expect, test } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { buildWebPersonalPackage, type WebPersonalPackage } from './support/personal-assets-web-fixtures.mts'
import { runMainScenario } from './support/personal-assets-web-main.mts'
import { runOwnerActionsScenario, runViewerScenario } from './support/personal-assets-web-extra.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

test.describe.configure({ mode: 'serial' })

let services: WebServices
let data: WebPermissionData
let fixture: WebPersonalPackage
let viewer: SessionAccount

const viewerEmail = 'ic011-personal-viewer@example.test'

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  fixture = await buildWebPersonalPackage()
  viewer = await createSessionAccount(services.apiBase, viewerEmail, 'IC011 个人素材查看者')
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

test('IC-011 重复导入 ID 独立，共享视频删除后可播放导出，回执经刷新重登跨端一致', async ({
  page,
  browser,
}) => {
  await runMainScenario(page, browser, { services, data, blocked: services.blocked }, fixture)
})

test('IC-011 个人素材页面支持创建、筛选、编辑、引用、同步核对与删除', async ({ page }) => {
  await runOwnerActionsScenario(page, { services, data, blocked: services.blocked })
})

test('IC-011 只读成员看不到他人个人素材且不能修改素材库', async ({ page }) => {
  await runViewerScenario(page, { services, data, blocked: services.blocked }, viewerEmail)
})
