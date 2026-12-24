import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { runBackoffAndAutoResubmitFlow } from './support/frame-jobs-web-backoff-flow.mts'
import { runLostResponseRecoveryFlow } from './support/frame-jobs-web-recovery-flow.mts'
import { runFirstSubmitFlow, runVersionsFlow } from './support/frame-jobs-web-submit-flow.mts'
import { startFrameWebServices, type FrameWebServices } from './support/frame-jobs-web-services.mts'

test.describe.configure({ mode: 'serial' })

let services: FrameWebServices

test.beforeAll(async () => {
  services = await startFrameWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('CY-007/05 附当前帧提交、关页按 jobId 找回、同名 v2 保留旧 v1 并完成单次结算', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const result = await runFirstSubmitFlow(page, services)
  await runVersionsFlow(result.page, services, result.first)
  await result.page.close()
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('CY-007/07 丢响应显示待核对并同键重试，重启后恢复、SSE 按 Last-Event-ID 补齐且终态不回退', async ({
  page,
}) => {
  const project = await services.createProject('FRAME-04 断线恢复')
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runLostResponseRecoveryFlow(page, services, project.id)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('CY-007/07 丢回执有限退避保留待核对，权威未受理后同键补交且仅一次执行结算', async ({ page }) => {
  const project = await services.createProject('FRAME-04 退避补交')
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runBackoffAndAutoResubmitFlow(page, services, project.id)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})
