import { expect, test } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'
import {
  runCanvasInsertRoundTripScenario,
  runCanvasLibraryScenario,
  runCanvasPendingImportScenario,
} from './support/personal-assets-web-canvas.mts'
import { buildWebPersonalInsertPackage } from './support/personal-assets-web-fixtures.mts'

test.describe.configure({ mode: 'serial' })

let services: WebServices
let data: WebPermissionData

test.beforeAll(async () => {
  services = await startWebServices({ readThroughPlatform: true })
  data = await prepareWebPermissions(services.apiBase)
  const fixture = await buildWebPersonalInsertPackage()
  const imported = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${data.workspaces.ic}/workbenches/ic/personal-assets/import`,
    {
      method: 'POST',
      cookie: data.accounts.ic.cookie,
      body: { fileName: '插入素材.zip', contentBase64: fixture.archive.toString('base64') },
    },
  )
  expect(imported.status, imported.text).toBe(201)
  expect((imported.body.entries as unknown[]).length).toBe(4)
})

test.afterAll(async () => {
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web、模拟平台与对象存储').toEqual([])
})

test('IC-011 非画布页不渲染插入按钮，画布内主按钮在浅色深色主题恢复强调样式', async ({ page }) => {
  await runCanvasLibraryScenario(page, { services, data })
})

test('IC-011 四类个人素材可插入画布、保存重开并真实渲染播放，保存中不显示无效插入按钮', async ({ page }) => {
  await runCanvasInsertRoundTripScenario(page, { services, data })
})

test('IC-011 删除待导入节点后不再提交导入，保存失败保留原请求并可在重试时成功', async ({ page }) => {
  await runCanvasPendingImportScenario(page, { services, data })
})
