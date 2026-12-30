import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  expectNotice,
  loginNarration,
  recordNarrationTraffic,
  waitNarrationPage,
} from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'
import {
  TOUR_LOCKED_MESSAGE,
  TOUR_NO_PENDING_MESSAGE,
  TOUR_SCRIPT,
  freezeSegmentViaApi,
  getTourDetailApi,
  getTourHistoryApi,
  getTourTaskApi,
  listOf,
  reloadAndOpenTourTask,
} from './support/jm-007-tour-web-flow.mts'

let services: NarrationWebServices
let tourTaskId = ''

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: test.info().outputDir,
    label: 'JM-007',
    batch: 'jm007web',
    email: 'web-jm-007-owner@example.test',
    viewerEmail: 'web-jm-007-viewer@example.test',
  })
})

test.afterAll(async () => {
  await services?.close()
})

async function openNarration(page: Page, canWrite = true): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, canWrite)
}

function taskBody(result: { body?: unknown }): Record<string, unknown> {
  const body = result.body as Record<string, unknown>
  return body.task as Record<string, unknown>
}

async function createTourDraft(page: Page): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  const scene = page.getByTestId('narration-task-scene')
  const kind = page.getByTestId('narration-task-kind')
  await scene.fill('合成带看场景')
  await kind.selectOption('tour')
  await expect(scene).toBeHidden()
  await kind.selectOption('narration')
  await expect(scene).toHaveValue('合成带看场景')
  await kind.selectOption('tour')
  await expect(scene).toBeHidden()
  await expect(page.getByTestId('tour-settings-panel')).toBeVisible()
  await expect(page.getByTestId('tour-theme')).toHaveValue('factory')
  await expect(page.getByTestId('tour-style')).toHaveValue('natural')
  await page.getByTestId('tour-style').selectOption('urban')
  await page.getByTestId('tour-shot-pacing').selectOption('continuous')
  await page.getByTestId('tour-product-details').fill('合成宠物床产品说明')
  await page.getByTestId('tour-notes').fill('合成带看拍摄要求')
  await page.getByTestId('narration-task-name').fill('合成场景带看网页任务')
  await page.getByTestId('narration-task-script').fill(TOUR_SCRIPT)
  await page.getByTestId('narration-task-speed').fill('2')
  await page.getByTestId('narration-task-budget').fill('300')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expect(page.getByTestId('tour-route-version')).toHaveText('路线 v1')
  const item = page.getByTestId('narration-task-item').first()
  await expect(item).toHaveAttribute('data-kind', 'tour')
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  expect(taskBody(await getTourTaskApi(services, taskId ?? '')).scene).toBe('合成带看场景')
  await services.screenshot(page, '01-tour-draft-v1.png')
  return taskId ?? ''
}

async function planTourSegments(page: Page, taskId: string): Promise<void> {
  await clickAndAwait(page, page.getByTestId('narration-plan'), 'POST', '/plan', 200)
  await expectNotice(page, 'ok', '已按目标时长完成均衡分段（v2）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expect(page.getByTestId('tour-route-version')).toHaveText('路线 v2')
  await expect(page.getByTestId('tour-segment-card-0')).toBeVisible()
  await expect(page.getByTestId('tour-segment-card-1')).toBeVisible()
  await expect(page.getByTestId('tour-segment-card-2')).toBeVisible()
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-pending', '0,1,2')
  const detail = await getTourDetailApi(services, taskId)
  expect(detail.status).toBe(200)
  const body = detail.body as Record<string, unknown>
  const tour = body.tour as Record<string, unknown>
  const snapshot = tour.snapshot as Record<string, unknown>
  const segments = snapshot.segments as Record<string, unknown>[]
  for (let index = 0; index < 3; index += 1) {
    await expect(page.getByTestId(`tour-segment-route-${index}`)).toContainText(
      String(segments[index]?.route),
    )
    await expect(page.getByTestId(`tour-segment-sound-${index}`)).toContainText('声音：')
    await expect(page.getByTestId(`tour-segment-action-${index}`)).toContainText('动作：')
    await expect(page.getByTestId(`tour-segment-shots-${index}`)).toContainText('分镜')
  }
  await services.screenshot(page, '02-tour-planned-v2.png')
}

async function assertInvalidPlanRejected(page: Page, taskId: string): Promise<void> {
  await page.getByTestId('tour-plan-cut-policy-0').selectOption('long_action')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', `/jm/tasks/${taskId}/tour`, 400)
  await expectNotice(page, 'error', '请说明需要省略的较长路程，不为改变构图随意硬切')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expect(page.getByTestId('tour-route-version')).toHaveText('路线 v2')
  await page.getByTestId('tour-plan-cut-policy-0').selectOption('continuous')
}

async function editPlan(page: Page): Promise<void> {
  await page.getByTestId('tour-plan-area-0').selectOption('production')
  await page.getByTestId('tour-plan-movement-0').selectOption('walk')
  await page.getByTestId('tour-plan-end-area-0').selectOption('inspection')
  await page.getByTestId('tour-plan-area-1').selectOption('display')
  await page.getByTestId('tour-plan-area-2').selectOption('packing')
  await page.getByTestId('tour-plan-notes-1').fill('检验区补充说明')
  await expect(page.getByTestId('tour-segment-card-0')).toHaveAttribute('data-movement', 'walk')
  await expect(page.getByTestId('tour-segment-card-0')).toHaveAttribute('data-area', 'production')
  await expect(page.getByTestId('tour-segment-card-1')).toHaveAttribute('data-area', 'display')
}

type LastResult = { kind: string; updated: number[]; unchanged: number[] }

async function lastResultOf(page: Page): Promise<LastResult> {
  const result = page.getByTestId('tour-last-result')
  await expect(result).toBeVisible()
  const updated = ((await result.getAttribute('data-updated')) ?? '')
    .split(',')
    .filter((value) => value.length > 0)
    .map(Number)
  const unchanged = ((await result.getAttribute('data-unchanged')) ?? '')
    .split(',')
    .filter((value) => value.length > 0)
    .map(Number)
  return { kind: (await result.getAttribute('data-kind')) ?? '', updated, unchanged }
}

async function assertHistoryMatchesApi(page: Page, taskId: string, expected: LastResult): Promise<void> {
  const history = await getTourHistoryApi(services, taskId)
  expect(history.status).toBe(200)
  const body = history.body as Record<string, unknown>
  const operations = body.operations as Record<string, unknown>[]
  const latest = operations[0]
  expect(latest?.kind).toBe(expected.kind)
  expect(listOf(latest ?? {}, 'updated_segments')).toEqual(expected.updated)
  expect(listOf(latest ?? {}, 'unchanged_segments')).toEqual(expected.unchanged)
  const detail = await getTourDetailApi(services, taskId)
  const tour = (detail.body as Record<string, unknown>).tour as Record<string, unknown>
  expect(Number(tour.route_version)).toBe(Number(body.route_version))
  await expect(page.getByTestId('tour-route-version')).toHaveText(`路线 v${String(body.route_version)}`)
  const sequence = Number(latest?.sequence)
  await expect(page.getByTestId(`tour-operation-result-${sequence}`)).toContainText(
    `更新 ${expected.updated.map((index) => `第 ${index + 1} 段`).join('、') || '无'}`,
  )
}

async function saveValidPlan(page: Page, taskId: string): Promise<void> {
  await editPlan(page)
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', `/jm/tasks/${taskId}/tour`, 200)
  await expectNotice(page, 'ok', `带看路线已保存（v3）`)
  await expect(page.getByTestId('narration-notice')).toContainText('已回读核对')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('tour-route-version')).toHaveText('路线 v3')
  await expect(page.getByTestId('tour-segment-route-0')).toContainText('产品检验区')
  await expect(page.getByTestId('tour-segment-route-1')).toContainText('产品展示区')
  const result = await lastResultOf(page)
  expect(result.kind).toBe('save_plan')
  expect(result.updated.length).toBeGreaterThan(0)
  await assertHistoryMatchesApi(page, taskId, result)
  const detail = await getTourDetailApi(services, taskId)
  const tour = (detail.body as Record<string, unknown>).tour as Record<string, unknown>
  const segments = (tour.snapshot as Record<string, unknown>).segments as Record<string, unknown>[]
  await expect(page.getByTestId('tour-segment-route-0')).toContainText(String(segments[0]?.route))
  await expect(page.getByTestId('tour-route-versions')).toContainText('路线 v1')
  await expect(page.getByTestId('tour-route-versions')).toContainText('路线 v3')
  await services.screenshot(page, '03-tour-saved-v3.png')
}

async function freezeFirstAndOptimize(page: Page, taskId: string): Promise<void> {
  const beforeDetail = await getTourDetailApi(services, taskId)
  const beforeTour = (beforeDetail.body as Record<string, unknown>).tour as Record<string, unknown>
  const beforeSegments = (beforeTour.snapshot as Record<string, unknown>).segments as Record<
    string,
    unknown
  >[]
  const route0 = String(beforeSegments[0]?.route)
  await freezeSegmentViaApi(services, taskId, 0)
  await reloadAndOpenTourTask(page, services, taskId)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-pending', '1,2')
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-frozen', '0')
  await expect(page.getByTestId('tour-segment-card-0')).toHaveAttribute('data-frozen', 'true')
  await expect(page.getByTestId('tour-segment-status-0')).toHaveText('已生成 · 冻结')
  await expect(page.getByTestId('tour-lock-note')).toHaveText(TOUR_LOCKED_MESSAGE)
  await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  await expect(page.getByTestId('tour-plan-area-0')).toBeDisabled()
  await expect(page.getByTestId('tour-optimize-pending')).toBeEnabled()
  await expect(page.getByTestId('tour-segment-route-0')).toContainText(route0)
  await services.screenshot(page, '04-tour-partial-locked.png')

  await clickAndAwait(page, page.getByTestId('tour-optimize-pending'), 'POST', `/tour/optimize`, 200)
  await expectNotice(page, 'ok', '仅优化未生成段完成（v5）')
  await expect(page.getByTestId('narration-notice')).toContainText('已回读核对')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v5')
  await expect(page.getByTestId('tour-segment-route-0')).toContainText(route0)
  await expect(page.getByTestId('tour-segment-card-0')).toHaveAttribute('data-frozen', 'true')
  const result = await lastResultOf(page)
  expect(result.kind).toBe('optimize_pending')
  expect(result.updated).toEqual([1, 2])
  expect(result.unchanged).toEqual([0])
  await assertHistoryMatchesApi(page, taskId, result)
  await services.screenshot(page, '05-tour-optimized-v5.png')
}

async function assertStaleConflictAndSecondOptimize(page: Page, taskId: string): Promise<void> {
  await freezeSegmentViaApi(services, taskId, 1)
  await clickAndAwait(page, page.getByTestId('tour-optimize-pending'), 'POST', `/tour/optimize`, 409)
  await expectNotice(page, 'error', '任务已变化，请刷新后重试')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v5')
  const taskAfterConflict = await getTourTaskApi(services, taskId)
  expect(Number(taskBody(taskAfterConflict).version)).toBe(6)

  await reloadAndOpenTourTask(page, services, taskId)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v6')
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-pending', '2')
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-frozen', '0,1')
  const frozenRoutes = await Promise.all([
    page.getByTestId('tour-segment-route-0').innerText(),
    page.getByTestId('tour-segment-route-1').innerText(),
  ])
  await clickAndAwait(page, page.getByTestId('tour-optimize-pending'), 'POST', `/tour/optimize`, 200)
  await expectNotice(page, 'ok', '仅优化未生成段完成（v7）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v7')
  await expect(page.getByTestId('tour-segment-route-0')).toHaveText(frozenRoutes[0] ?? '')
  await expect(page.getByTestId('tour-segment-route-1')).toHaveText(frozenRoutes[1] ?? '')
  const result = await lastResultOf(page)
  expect(result.kind).toBe('optimize_pending')
  // The previous optimization filled the remaining cuts. A complete plan stays intact.
  expect(result.updated).toEqual([])
  expect(result.unchanged).toEqual([0, 1, 2])
  const after = taskBody(await getTourTaskApi(services, taskId))
  expect(Number(after.version)).toBe(7)
  expect(after.segments).toEqual(taskBody(taskAfterConflict).segments)
  await assertHistoryMatchesApi(page, taskId, result)
  await services.screenshot(page, '06-tour-second-optimize-v7.png')
}

async function assertAllGeneratedLocked(page: Page, taskId: string): Promise<void> {
  const historyBefore = await getTourHistoryApi(services, taskId)
  const before = historyBefore.body as Record<string, unknown>
  const taskBefore = await getTourTaskApi(services, taskId)
  const segmentsBefore = JSON.stringify(taskBody(taskBefore).segments)
  await freezeSegmentViaApi(services, taskId, 2)
  await reloadAndOpenTourTask(page, services, taskId)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v8')
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-pending', '')
  await expect(page.getByTestId('tour-pending-summary')).toHaveAttribute('data-frozen', '0,1,2')
  for (const index of [0, 1, 2]) {
    await expect(page.getByTestId(`tour-segment-card-${index}`)).toHaveAttribute('data-frozen', 'true')
    await expect(page.getByTestId(`tour-segment-status-${index}`)).toHaveText('已生成 · 冻结')
    await expect(page.getByTestId(`tour-plan-area-${index}`)).toBeDisabled()
  }
  await expect(page.getByTestId('tour-lock-note')).toHaveText(TOUR_LOCKED_MESSAGE)
  await expect(page.getByTestId('tour-no-pending-note')).toHaveText(TOUR_NO_PENDING_MESSAGE)
  await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  await expect(page.getByTestId('tour-optimize-pending')).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('narration-task-name')).toBeDisabled()
  await expect(page.getByTestId('narration-task-kind')).toBeDisabled()
  await expect(page.getByTestId('tour-history-panel')).toBeVisible()
  const historyAfter = await getTourHistoryApi(services, taskId)
  const after = historyAfter.body as Record<string, unknown>
  expect(after.route_version).toBe(before.route_version)
  expect((after.operations as unknown[]).length).toBe((before.operations as unknown[]).length)
  await expect(page.getByTestId('tour-history-route-version')).toContainText(
    `当前路线 v${String(after.route_version)}`,
  )
  const taskAfter = await getTourTaskApi(services, taskId)
  expect(Number(taskBody(taskAfter).version)).toBe(8)
  expect(JSON.stringify(taskBody(taskAfter).segments)).not.toBe(segmentsBefore)
  await services.screenshot(page, '07-tour-all-generated-locked.png')
}

test('场景带看：配置、路线保存、局部优化、冲突刷新、全量锁定与历史一致', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarration(page)
  const taskId = await createTourDraft(page)
  tourTaskId = taskId
  await planTourSegments(page, taskId)
  await assertInvalidPlanRejected(page, taskId)
  await saveValidPlan(page, taskId)
  await freezeFirstAndOptimize(page, taskId)
  await assertStaleConflictAndSecondOptimize(page, taskId)
  await assertAllGeneratedLocked(page, taskId)
  await traffic.flush()
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('JM-007 只读成员可查看带看路线、历史与锁定提示但不能编辑且无写请求', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await openNarration(page, false)
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${tourTaskId}"]`)
  await expect(item).toBeVisible()
  await expect(item).toHaveAttribute('data-kind', 'tour')
  const detailLoaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${tourTaskId}/tour`) &&
      response.status() === 200,
    { timeout: 15_000 },
  )
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${tourTaskId}`, 200)
  await detailLoaded
  await expect(page.getByTestId('tour-plan-panel')).toBeVisible()
  await expect(page.getByTestId('tour-readonly-note')).toBeVisible()
  await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  await expect(page.getByTestId('tour-optimize-pending')).toBeDisabled()
  await expect(page.getByTestId('tour-plan-area-0')).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('narration-task-name')).toBeDisabled()
  await expect(page.getByTestId('tour-lock-note')).toHaveText(TOUR_LOCKED_MESSAGE)
  await expect(page.getByTestId('tour-history-panel')).toBeVisible()
  await expect(page.getByTestId('tour-history-route-version')).toContainText('当前路线 v5')
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  await services.screenshot(page, '08-tour-viewer-readonly.png')
  await traffic.flush()
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
