import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  applyExpiredThenAuthorized,
  assertGenerateBlockedWithoutMaterial,
  assertModelsAndBudget,
  assertNoSecretLeak,
  createDraft,
  editAndSave,
  loginNarration,
  openNarrationFromDetail,
  recordNarrationTraffic,
  reloadAndReopen,
  restoreModelAndCheckReady,
  revokeModelAndBlock,
  verifyViewerReadonly,
} from './support/jm-001-narration-web-flow.mts'
import {
  narrationWebScreenshot,
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('按平台身份查看授权模型、预算与撤权状态，编辑保存并重开可编辑口播任务', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarrationFromDetail(page, services)
  await assertModelsAndBudget(page)
  await narrationWebScreenshot(page, '01-models-budget.png')
  const taskId = await createDraft(page)
  await assertGenerateBlockedWithoutMaterial(page)
  await narrationWebScreenshot(page, '02-draft-before-material.png')
  await applyExpiredThenAuthorized(page, services)
  await narrationWebScreenshot(page, '03-applied-library-v2.png')
  await editAndSave(page, taskId)
  await narrationWebScreenshot(page, '04-edited-saved-v3.png')
  await reloadAndReopen(page, services, taskId)
  await narrationWebScreenshot(page, '05-reopened-v3.png')
  await revokeModelAndBlock(page, services)
  await narrationWebScreenshot(page, '06-revoked-generate-blocked.png')
  await restoreModelAndCheckReady(page, services)
  await narrationWebScreenshot(page, '07-ready-check.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('只读角色可查看授权模型与任务但不能编辑或发起生成，且不泄露密钥', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await verifyViewerReadonly(page, services, traffic)
  await narrationWebScreenshot(page, '08-viewer-readonly.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
