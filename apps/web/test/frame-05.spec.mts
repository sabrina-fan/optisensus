import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { runFrame05WebFlow } from './support/frame-05-web-flow.mts'
import {
  startFrameStudioWebServices,
  type FrameStudioWebServices,
} from './support/frame-studio-web-services.mts'

test.describe.configure({ mode: 'serial' })

let services: FrameStudioWebServices

test.beforeAll(async () => {
  services = await startFrameStudioWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('FRAME-05 授权失效自动续签、终态失败手动重试、取消释放、成功优先、终态冲突冻结与只读撤权界面', async ({
  page,
}) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runFrame05WebFlow(page, services, services.project.id)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})
