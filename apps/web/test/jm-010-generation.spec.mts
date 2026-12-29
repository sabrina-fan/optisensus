import { videoBill } from './support/jm-cny-gateway.mts'
import assert from 'node:assert/strict'
import { expect, test } from '@playwright/test'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration, recordNarrationTraffic } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { resetSegmentReviewScenario } from './support/jm-013-segment-review-web-flow.mts'
import { recordReferenceTraffic } from './support/jm-008-reference-web-common.mts'
import {
  assertInitialNarrationPanel,
  assertOldVersionPreserved,
  assertSettledBudget,
  assertStoppedNarration,
} from './support/jm-010-generation-web-assertions.mts'
import { finishWebAudit } from './support/jm-010-generation-web-audit.mts'
import { assertAsyncPersistence } from './support/jm-010-generation-web-async-assertions.mts'
import {
  WEB_GEN_ASYNC_PROFILE,
  WEB_GEN_SEGMENT_1,
  WEB_GEN_SEGMENT_2,
  createGenerationTaskViaApi,
  getGenerationViaApi,
  openGenerationTask,
  reloadAndOpenGenerationTask,
  seedGenerationWebProfiles,
  seedTourProgressProfile,
  seedGenerationWebUsage,
  submitGenerationViaApi,
} from './support/jm-010-generation-web-flow.mts'
import { runGenerationReferenceReconfirmWebScenario } from './support/jm-010-generation-jm008-web.mts'
import {
  extractTailFrameForSecondSegment,
  openNarrationGenerationFlow,
  refreshAsyncFirstNarrationSegment,
  replaceSecondNarrationSegment,
  stopNarrationGeneration,
  submitAsyncFirstNarrationSegment,
  submitFirstNarrationSegment,
  submitSecondNarrationSegment,
} from './support/jm-010-generation-web-steps.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    bill: videoBill(),
    screenshotDir:
      process.env.JM_PROGRESS_EVIDENCE === '1'
        ? '.cache/jm-progress/legacy10'
        : '.scratch/delivery/evidence/JM-010',
    label: 'JM-010',
    batch: 'jm010web',
    email: 'web-jm-010-owner@example.test',
    viewerEmail: 'web-jm-010-viewer@example.test',
    media: true,
    partSizeBytes: 16_384,
  })
  await configureSegmentReviewBudgets(services)
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
})

test.afterEach(() => {
  resetSegmentReviewScenario(services)
})

test.afterAll(async () => {
  await services?.close()
})

test('口播两段编排：首段720p、确认与尾帧、后续480p、单段替换保留旧版、停止后不再派发', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const taskId = await openNarrationGenerationFlow(page, services)
  const panel = page.getByTestId('narration-generation-panel')
  await assertInitialNarrationPanel(page, panel, services)
  const attempt1 = await submitFirstNarrationSegment(page, services, taskId, panel)
  await extractTailFrameForSecondSegment(page, services, taskId, panel, attempt1)
  const attempt2 = await submitSecondNarrationSegment(page, services, taskId)
  const attempt3 = await replaceSecondNarrationSegment(page, services, taskId, panel, attempt2)
  await assertOldVersionPreserved(services, page, taskId, attempt2, attempt3)
  const stop = await stopNarrationGeneration(page, services, taskId)
  await assertStoppedNarration(page, services, taskId, panel, stop)
  await assertSettledBudget(services, taskId, 3, 240)
  await finishWebAudit(page, traffic, services, blocked)
})

test('异步供应商任务：提交后保留任务号与待查单，原授权查单成功并激活版本与预算结算', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const taskId = await createGenerationTaskViaApi(services, {
    name: 'JM-010 异步查单',
    profileKey: WEB_GEN_ASYNC_PROFILE,
    segments: [
      { text: WEB_GEN_SEGMENT_1, duration: 5 },
      { text: WEB_GEN_SEGMENT_2, duration: 6 },
    ],
  })
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, taskId)
  const pending = await submitAsyncFirstNarrationSegment(page, services, taskId)
  await expect(page.getByTestId('narration-generation-status')).toHaveRole('status')
  await expect(page.getByTestId('narration-generation-notice')).toHaveRole('status')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveRole('status')
  const segment = page.getByTestId('narration-generation-segment-1')
  await expect(
    page.getByTestId('narration-generation-segment-2').getByRole('note', { name: '时长来源' }),
  ).toHaveCount(0)
  const duration = segment.getByRole('note', { name: '时长来源' })
  await expect(duration).toHaveText('请求时长 5 秒 · 平台回执时长未提供')
  const succeeded = await refreshAsyncFirstNarrationSegment(page, services, taskId, pending)
  assert.equal(succeeded.durationSec, 5)
  assert.equal(succeeded.artifact?.durationMs, 2400)
  await expect(duration).toContainText('请求时长 5 秒 · 平台回执时长 2400 ms')
  await assertAsyncPersistence(services, taskId, pending, succeeded)
  await reloadAndOpenGenerationTask(page, services, taskId)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(duration).toBeVisible()
  await expect(duration).toHaveText(
    '请求时长 5 秒 · 平台回执时长 2400 ms。平台可能沿用请求值，实际片长和费用需另行核实。',
  )
  await duration.scrollIntoViewIfNeeded()
  await expect(duration).toBeInViewport({ ratio: 1 })
  expect(await duration.ariaSnapshot()).toContain('请求时长 5 秒 · 平台回执时长 2400 ms')
  expect(await duration.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('duration-reopened.png') })
  await finishWebAudit(page, traffic, services, blocked)
})

test('参考替换失效与重新确认：Web 阻止旧段提交，重新确认后引用加工版本并展示追踪', async ({ page }) => {
  test.setTimeout(240_000)
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordReferenceTraffic(page, services)
  await runGenerationReferenceReconfirmWebScenario(page, services)
  await finishWebAudit(page, traffic, services, blocked)
})

test('只读成员可查看生成记录、供应商任务号与版本，但所有写控件禁用且无写请求', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const taskId = await createGenerationTaskViaApi(services, {
    name: 'JM-010 只读成员查看',
    profileKey: 'video-generation',
    segments: [
      { text: WEB_GEN_SEGMENT_1, duration: 5 },
      { text: WEB_GEN_SEGMENT_2, duration: 6 },
    ],
  })
  const attempt = await submitGenerationViaApi(services, taskId, 1, 'web-viewer-gen-1')
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.resolution, '720p')
  const generation = await getGenerationViaApi(services, taskId)

  await loginNarration(page, services, services.viewerEmail)
  await openNarrationPage(page, services, false)
  await openGenerationTask(page, services, taskId)
  const panel = page.getByTestId('narration-generation-panel')
  await expect(panel).toHaveAttribute('data-can-write', 'false')
  await expect(panel).toHaveAttribute('data-task-version', String(generation.taskVersion))
  await expect(page.getByTestId('narration-generation-readonly')).toBeVisible()
  await expect(page.getByTestId('narration-generation-readonly')).toContainText('只读成员')
  await expect(page.getByTestId('narration-generation-policy')).toContainText('口播首段按 720p 标准生成')
  await expect(page.getByTestId('narration-generation-status')).toContainText(
    `任务 v${generation.taskVersion}`,
  )
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(attempt.providerRequestId!)
  await expect(page.getByTestId('narration-generation-version-1')).toContainText('成片版本 v1')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText(attempt.versionId!)
  await expect(page.getByTestId('narration-generation-artifact-1')).toHaveAttribute('data-width', '720')
  await expect(page.getByTestId('narration-generation-artifact-1')).toHaveAttribute('data-height', '1280')
  await expect(page.getByTestId('jm-reference-reconfirm-button')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-reload')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-stop')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-stop-reason')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-replace-1')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-submit-2')).toBeDisabled()
  const checkBill = page.getByTestId('narration-generation-refresh-1')
  await expect(checkBill).toHaveCount(1)
  await expect(checkBill).toHaveText('查单')
  await expect(checkBill).toBeDisabled()
  await expect(
    page.getByTestId('jm-price-1').getByText('供应商实扣 0.000080 元', { exact: true }),
  ).toHaveCount(1)
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  await services.screenshot(page, '09-viewer-readonly.png')
  await finishWebAudit(page, traffic, services, blocked)
})

import { createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
for (const mode of ['口播', '带看']) {
  test('OPT-JIMENG R1 ' + mode + ' 停止仅阻止后续派发', async ({ page }) => {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.assetsBase])
    const tour = mode === '带看'
    if (tour) seedTourProgressProfile(services)
    const params = tour
      ? {
          tourLibrary: await createLibrary(services.apiBase, services.ownerCookie, services.workspaceId, {
            name: '合成带看',
            validUntil: null,
            tourPortrait: singlePortrait(),
          }),
        }
      : {}
    const taskId = await createGenerationTaskViaApi(services, {
      ...params,
      name: '合成' + mode + '停止提示',
      profileKey: tour ? 'tour-progress-async' : WEB_GEN_ASYNC_PROFILE,
      segments: [{ text: '我们从生产区走向包装区。', duration: 5 }],
    })
    const pending = await submitGenerationViaApi(
      services,
      taskId,
      1,
      'local-stop-' + (tour ? 'tour' : 'speech'),
    )
    const original = await getGenerationViaApi(services, taskId)
    const generation = {
      ...original,
      activeJimeng: true,
      stopped: true,
      stoppedAt: new Date().toISOString(),
      stopReason: '用户停止',
    }
    const path = '**/tasks/' + taskId + '/generation'
    // 注入已停止后续派发、供应商原单仍在途的响应，仅验证两个页面共用的停止反馈。
    await page.route(path + '/stop', async (route) => {
      await page.route(path, (r) => r.fulfill({ json: { status: 'ok', generation } }))
      await route.fulfill({ json: { status: 'ok', generation, attempt: pending } })
    })
    await loginNarration(page, services)
    await openNarrationPage(page, services, true)
    await openGenerationTask(page, services, taskId)
    await page.getByRole('button', { name: '分段生成', exact: true }).first().click({ timeout: 8000 })
    await page.getByTestId('narration-generation-stop').click({ timeout: 8000 })
    const panel = page.getByTestId('narration-generation-panel')
    await expect(panel).toContainText('已停止后续提交，已提交的即梦任务不可取消，请继续查询原单')
    const notice = page.getByTestId('narration-generation-notice')
    await expect(notice).toContainText('已提交的即梦任务不可取消')
    await notice.scrollIntoViewIfNeeded()
    await page.locator('#jm-generation').screenshot({
      animations: 'disabled',
      path: '../../.cache/audit/' + (tour ? 'tour' : 'speech') + '.png',
    })
    expect(blocked).toEqual([])
  })
}
