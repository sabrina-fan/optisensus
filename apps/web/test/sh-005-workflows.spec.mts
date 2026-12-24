import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  login,
  openWorkbenchDetail,
  openWorkflowFromDetail,
  openWorkflowPage,
} from './support/sh-005-workflow-web-flow.mts'
import {
  rejectAndReopenEditing,
  resumeCanvasAndFinish,
  resumeEditingAndFinish,
  resumeSegmentAndComplete,
  runCanvasToFailure,
  runEditingToFailure,
  runSegmentToFailure,
  verifyRejections,
  verifyReadonlyViewer,
} from './support/sh-005-workflow-web-scenarios.mts'
import {
  startWorkflowWebServices,
  workflowScreenshot,
  type WorkflowWebServices,
} from './support/sh-005-workflow-web-services.mts'

let services: WorkflowWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startWorkflowWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('画布节点样例：从工作台详情进入，等待、失败后仅恢复未完成节点并完成', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkbenchDetail(page, services, 'ic')
  await workflowScreenshot(page, '00-workbench-detail-link.png')
  await openWorkflowFromDetail(page, services, 'ic')
  const state = await runCanvasToFailure(page, services)
  await resumeCanvasAndFinish(page, services, state)
  expect(blocked).toEqual([])
})

test('剪辑审批样例：确认门等待不放行下游，失败后仅重启渲染并保留审批与退回重开', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'cy')
  const state = await runEditingToFailure(page, services)
  await resumeEditingAndFinish(page, services, state)
  await rejectAndReopenEditing(page, services)
  expect(blocked).toEqual([])
})

test('分段复核样例：串行分段、失败后仅恢复第三段、确认门与汇合完成', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'jm')
  const state = await runSegmentToFailure(page, services)
  await resumeSegmentAndComplete(page, services, state)
  expect(blocked).toEqual([])
})

test('循环依赖与缺少输入在前端展示服务端拒绝且不新增运行', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'ic')
  await verifyRejections(page)
  expect(blocked).toEqual([])
})

test('只读成员可查看工作流与运行历史，但所有写操作保持禁用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services, services.viewerEmail)
  await openWorkflowPage(page, services, 'ic')
  await verifyReadonlyViewer(page)
  expect(blocked).toEqual([])
})
