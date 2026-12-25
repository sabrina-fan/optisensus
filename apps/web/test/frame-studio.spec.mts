import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createStudioFixtures,
  runStudioMainFlow,
  runStudioNegativeFlow,
  runStudioUnprovenBrowserFlow,
  runStudioVersionIsolationFlow,
  type StudioFixtures,
  type StudioShared,
} from './support/frame-studio-web-flow.mts'
import {
  startFrameStudioWebServices,
  type FrameStudioWebServices,
} from './support/frame-studio-web-services.mts'

test.describe.configure({ mode: 'serial' })

let services: FrameStudioWebServices
let fixtures: StudioFixtures
let shared: StudioShared

test.beforeAll(async () => {
  services = await startFrameStudioWebServices()
  fixtures = await createStudioFixtures()
})

test.afterAll(async () => {
  await fixtures?.cleanup().catch(() => undefined)
  await services?.close()
})

test('FRAME-03 上传续传、精确取帧 41.66/41.67ms、附图校验重排、验图登记结算与预览过期刷新撤销', async ({
  page,
}) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  shared = await runStudioMainFlow(page, services, fixtures, services.project.id)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('FRAME-03 同名新版本 v2、v1 迟到只入原历史，历史旧版本重新鉴权查看且不重执行', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  expect(shared, '主流程需先完成').toBeTruthy()
  const isolated = await runStudioVersionIsolationFlow(page, services, shared)
  expect(isolated.versionV2).not.toBe(shared.versionV1)
  expect(isolated.jobDelayedV1).not.toBe(shared.jobGreen)
  expect(isolated.jobV2).not.toBe(isolated.jobDelayedV1)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('FRAME-03 非整数 PTS、超出帧区间与映射空隙均在网页提示并阻止附图提交，不创建任务', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runStudioNegativeFlow(page, services)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('FRAME-03 requestVideoFrameCallback 缺失时无法证明实际 PTS，阻止附图提交，不创建任务', async ({
  page,
}) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runStudioUnprovenBrowserFlow(page, services)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})
