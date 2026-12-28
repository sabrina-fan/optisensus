import { expect, test, type Page } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { setRoutes, type Capture } from './support/ic-013-hypit-routes.mts'
import {
  confirmUnknown,
  analyzeWithStop,
  choosePersonalSource,
  openHypit,
  resumeCompareAndCapture,
  startAndStopGeneration,
  verifyTerminalAnalysisReset,
  verifyTimedOutSubmitRecovery,
  verifyHandoffLifecycle,
  verifyPopostHandoff,
  verifyReplaceAndRemove,
  verifyTaskResetAndForget,
} from './support/ic-013-hypit-flow.mts'

let services: WebServices | undefined

test.beforeAll(async () => {
  services = await startWebServices()
})

test.afterAll(async () => {
  await services?.close()
  services = undefined
})

async function openStudio(
  page: Page,
  email: string,
  workspaceName: string,
  failures: Pick<Capture, 'generateFailures' | 'analyzeFailures'> = {},
) {
  page.setDefaultTimeout(12_000)
  if (!services) throw new Error('Web 服务未启动')
  const blocked: string[] = []
  const capture: Capture = { analyze: [], generate: [], lastProfile: '', popostWrites: 0, ...failures }
  await blockExternal(page, new URL(services.webBase).origin, blocked, [
    services.platformUrl,
    services.assets.url,
  ])
  await setRoutes(page, services.webBase, capture)
  await openHypit(page, services.apiBase, services.webBase, email, workspaceName)
  return { blocked, capture }
}

test('IC-013 正式入口完整复刻、查询控制、替换确认与 Popost 交接', async ({ page }) => {
  test.setTimeout(300_000)
  const { blocked, capture } = await openStudio(page, 'hypit-full@example.test', '完整复刻空间')
  await choosePersonalSource(page)
  await expect(page.getByText(/分析可能计费/u)).toBeVisible()
  await page.getByLabel('语音转写').selectOption('zh')
  await analyzeWithStop(page, capture)
  await expect(page.getByText(/仅发送提示词.*视频模型计费/u)).toBeVisible()
  await page.getByLabel('使用原片作为参考视频').check()
  await expect(page.getByText(/发送原片和提示词.*视频模型计费/u)).toBeVisible()
  expect(capture.generate).toHaveLength(0)
  await startAndStopGeneration(page, capture)
  await resumeCompareAndCapture(page)
  await verifyTaskResetAndForget(page)
  await verifyReplaceAndRemove(page)
  await verifyPopostHandoff(page, capture)
  expect(blocked).toEqual([])
})

test('IC-013 提交超时后刷新可继续查询并复用原幂等键', async ({ page }) => {
  test.setTimeout(180_000)
  const { blocked, capture } = await openStudio(page, 'hypit-recovery@example.test', '恢复测试空间', {
    generateFailures: 1,
  })
  await verifyTimedOutSubmitRecovery(page, capture)
  expect(blocked).toEqual([])
})

test('IC-013 分析终态失败后换键重试，视频参数被拒后可编辑并重新提交', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const { blocked, capture } = await openStudio(page, 'hypit-analysis-reset@example.test', '分析重试空间', {
    analyzeFailures: 1,
  })
  await verifyTerminalAnalysisReset(page, capture)
  await page.route(
    /\/models\/generate$/u,
    (route) => route.fulfill({ status: 422, json: { code: 'INVALID_INPUT', message: '请修改视频参数' } }),
    { times: 1 },
  )
  const generate = page.getByRole('button', { name: '生成视频' })
  await generate.click()
  await confirmUnknown(page)
  await expect(page.getByRole('status')).toContainText('请修改视频参数')
  await expect(page.getByLabel('复刻提示词')).toBeEditable()
  await expect(page.getByRole('button', { name: '继续查询' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('rejected.png'), fullPage: true })
  await page.reload()
  await page.getByLabel('复刻提示词').fill('从海面推向沙滩')
  await generate.click()
  await confirmUnknown(page)
  await expect(page.getByRole('button', { name: '停止查询' })).toBeVisible()
  expect(capture.generate).toHaveLength(1)
  expect(blocked).toEqual([])
})

test('IC-013 → IC-014 刷新、撤权、丢弃与手动创建交接工程', async ({ page }) => {
  test.setTimeout(180_000)
  const { blocked, capture } = await openStudio(page, 'hypit-transfer@example.test', '交接草稿空间')
  await choosePersonalSource(page)
  await verifyHandoffLifecycle(page, capture)
  expect(blocked).toEqual([])
})

test('IC-013 新草稿默认关闭语音转写，分析不携带转写档案', async ({ page }, info) => {
  const { blocked, capture } = await openStudio(page, 'hypit-silent@example.test', '静音短片')
  await choosePersonalSource(page)
  await expect(page.getByLabel('语音转写')).toHaveValue('')
  await expect(page.getByLabel('转写模型')).toBeDisabled()
  await page.screenshot({ path: info.outputPath('transcription-off.png'), fullPage: true })
  await page.getByRole('button', { name: '生成复刻方案' }).click()
  await expect(page.getByLabel('复刻提示词')).toBeVisible({ timeout: 12000 })
  expect(capture.analyze).toHaveLength(1)
  expect(capture.analyze[0]?.language).toBe('')
  expect(capture.analyze[0]).not.toHaveProperty('speech')
  expect(capture.analyze[0]).not.toHaveProperty('speechVersion')
  expect(blocked).toEqual([])
})
