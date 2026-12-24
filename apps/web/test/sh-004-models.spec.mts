import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  loginAs,
  openModelSettingsDirect,
  openModelSettingsFromDetail,
  recordTraffic,
} from './support/sh-004-models-web-flow.mts'
import {
  memberInvoke,
  memberOverreachAndAudit,
  verifyMemberPage,
} from './support/sh-004-models-web-member-scenarios.mts'
import {
  assertOwnerAudit,
  configureRevokedProfile,
  createDefaultAndPublishV1,
  editDraftAndPublishV2,
  injectHiddenFields,
  invokeFirstTask,
  invokeSecondTask,
  invokeThirdTaskAndVerify,
  rollbackToV1,
  verifyFirstTaskPinned,
  verifyWorkbenchSwitch,
} from './support/sh-004-models-web-owner-scenarios.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

let services: ModelWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startModelWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('所有者按工作台与用途创建、发布、回退并验证新旧任务固定版本', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await loginAs(page, services)
  injectHiddenFields(services)
  await openModelSettingsFromDetail(page, services)
  await verifyWorkbenchSwitch(page, services)
  await createDefaultAndPublishV1(page)
  const task1 = await invokeFirstTask(page)
  await editDraftAndPublishV2(page)
  const task2 = await invokeSecondTask(page)
  await verifyFirstTaskPinned(page, task1)
  await rollbackToV1(page)
  await invokeThirdTaskAndVerify(page, task2)
  await configureRevokedProfile(page)
  await assertOwnerAudit(services)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('普通成员仅可选择授权模型，越权修改被拒绝并留审计', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await loginAs(page, services, services.memberEmail)
  await openModelSettingsDirect(page, services, 'ic', 'member')
  await verifyMemberPage(page, services, traffic.adminRequests().length)
  await memberInvoke(page)
  await memberOverreachAndAudit(page, services)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
