import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  runAsyncScenario,
  runBindingErrorScenario,
  runSyncScenario,
  runViewerScenario,
} from './support/ic-006-image-workflow-web-scenarios.mts'
import {
  startImageWorkflowWebServices,
  type ImageWorkflowWebServices,
} from './support/ic-006-image-workflow-web-services.mts'

let services: ImageWorkflowWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startImageWorkflowWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('IC-006 从工作台入口绑定模板配置节点并同步批量运行归档两项', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runSyncScenario(page, services)
  expect(blocked).toEqual([])
})

test('IC-006 异步批量运行查单、取消单项保留成功项并刷新重开可查单', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runAsyncScenario(page, services)
  expect(blocked).toEqual([])
})

test('IC-006 非法配置节点绑定被服务端拒绝且前端显示错误且不新增绑定', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runBindingErrorScenario(page, services)
  expect(blocked).toEqual([])
})

test('IC-006 只读成员只查看绑定摘要与运行历史且不渲染写操作', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runViewerScenario(page, services)
  expect(blocked).toEqual([])
})
