import { expect, test } from '@playwright/test'
import { verifyGalleryAcceptance } from './support/gallery-web-acceptance.mts'
import { prepareGalleryWebData, type GalleryWebContext } from './support/gallery-web-fixtures.mts'
import { verifyGalleryRejections, verifyGalleryViewerReadOnly } from './support/gallery-web-rejections.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

test.describe.configure({ mode: 'serial' })

let services: WebServices
let data: WebPermissionData
let context: GalleryWebContext

async function prepareGalleryContext(): Promise<GalleryWebContext> {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  const fixtures = await prepareGalleryWebData(services, data)
  return { services, data, fixtures }
}

test.beforeAll(async () => {
  context = await prepareGalleryContext()
})

test.afterAll(async () => {
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('CY-009 区分示意封面与参考样片，更新模板不改旧任务，同批逐条回读并支持成片恢复', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyGalleryAcceptance(page, context)
})

test('CY-009 未授权、示意封面与停用模板拒绝且不产生任务，其他工作台不展示图鉴', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyGalleryRejections(page, context)
})

test('CY-009 只读成员可读取图鉴、模板与任务回读，但所有写入控件禁用', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyGalleryViewerReadOnly(page, context)
})
