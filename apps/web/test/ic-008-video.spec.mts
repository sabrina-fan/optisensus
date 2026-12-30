import assert from 'node:assert/strict'
import { expect, test } from '@playwright/test'
import {
  IC008_ASSETS,
  IC008_MODELS,
  IC008_OWNER_EMAIL,
  IC008_VIEWER_EMAIL,
  blockLocal,
  captureIc008Screenshot,
  gotoVideoPage,
  holdRequestsOf,
  modelSubmitRequests,
  projectAssetCount,
  prepareCyProject,
  setupVideoRuntime,
  submitInvocationsOf,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'
import {
  checkCyVideo,
  confirmCost,
  checkCanvasVideo,
  checkVideoRevocation,
  directVideoForm,
  captureVideoRequests,
  addReference,
  expectFirstFrameRejections,
  expectFullModelCapabilities,
  expectLimitedModelRejection,
  fillCapabilityForm,
  fillPrompt,
  loginOwner,
  openVideoEntry,
  selectModel,
} from './support/ic-008-video-flow.mts'
import {
  assertGeneratedBodies,
  expectReloadedSuccess,
  expectVideoDownload,
  expectVideoPlayback,
  fillFullReferenceForm,
  recordGenerateRequests,
  seedGeneratedVersion,
  submitExpectSuccess,
  verifyArchivedResult,
} from './support/ic-008-video-archive-flow.mts'
import {
  expectLostReceiptState,
  expectRecoveringAfterReload,
  interceptLostReceipt,
  recoverLostReceipt,
} from './support/ic-008-video-recovery-flow.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

test.describe.configure({ mode: 'serial' })

let runtime: VideoRuntime

test.beforeAll(async () => {
  runtime = await setupVideoRuntime()
})

test.afterAll(async () => {
  if (!runtime) return
  const blocked = runtime.services.blocked
  await runtime.close()
  expect(blocked, '浏览器只应访问本机 Web 与允许的本机平台测试桩').toEqual([])
})

test('IC-008 工作台入口、能力表单与不支持组合提交前拒绝', async ({ page }) => {
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, IC008_OWNER_EMAIL)
  await openVideoEntry(page, runtime)
  const generateRequests = modelSubmitRequests(page)
  await selectModel(page, IC008_MODELS.full)
  await expectFullModelCapabilities(page, generateRequests)
  await fillCapabilityForm(page, '合成 IC-008 能力表单镜头')
  await captureIc008Screenshot(page, '01-model-capability-form.png')
  await expectFirstFrameRejections(page, generateRequests)
  await expectLimitedModelRejection(page, generateRequests)
  await captureIc008Screenshot(page, '02-unsupported-combination-rejected.png')
})

test('IC-008 按能力生成、归档版本化视频并支持播放下载与刷新保留', async ({ page }) => {
  await loginOwner(page, runtime)
  const simulator = runtime.services.modelSimulator
  const before = {
    operationsBefore: simulator.operations.length,
    requestsBefore: simulator.requests.length,
  }
  const recorder = recordGenerateRequests(page)
  await fillFullReferenceForm(page, '合成 IC-008 海边日落镜头')
  await captureIc008Screenshot(page, '03-capability-form-filled.png')
  const task = await submitExpectSuccess(page)
  assertGeneratedBodies(recorder)
  const archived = await verifyArchivedResult({ runtime, task, simulator, before })
  await captureIc008Screenshot(page, '04-archived-video-result.png')
  seedGeneratedVersion(runtime, archived.versionId, archived.fileName)
  await expectVideoPlayback({
    runtime,
    page,
    task,
    assetId: archived.assetId,
    versionId: archived.versionId,
  })
  await captureIc008Screenshot(page, '05-video-player.png')
  await verifyPlayerLayout(page)
  await expectVideoDownload({ runtime, page, task, ...archived })
  await captureIc008Screenshot(page, '06-download-complete.png')
  await expectReloadedSuccess({
    runtime,
    page,
    task,
    simulator,
    before,
    versionId: archived.versionId,
  })
})

test('IC-008 浏览器丢回执后刷新保留并能用同一幂等键恢复，不重复扣费与归档', async ({ page }) => {
  await loginOwner(page, runtime)
  const simulator = runtime.services.modelSimulator
  const before = {
    operationsBefore: simulator.operations.length,
    requestsBefore: simulator.requests.length,
    assetsBefore: await projectAssetCount(runtime),
  }
  const captured: Record<string, unknown>[] = []
  await interceptLostReceipt(page, captured)
  await selectModel(page, IC008_MODELS.full)
  await fillPrompt(page, '合成 IC-008 丢回执恢复镜头')
  await page.getByTestId('video-aspect-ratio').selectOption('9:16')
  await addReference(page, 0, 'first_frame', IC008_ASSETS.grid.assetId)
  await page.getByTestId('video-submit').click()
  await confirmCost(page)
  const expected = await expectLostReceiptState({ page, runtime, captured, simulator, before })
  await captureIc008Screenshot(page, '07-receipt-lost-recovering.png')
  await expectRecoveringAfterReload(page, expected.idempotencyKey, simulator, before.operationsBefore)
  await recoverLostReceipt({ page, runtime, simulator, before, expected })
  await captureIc008Screenshot(page, '08-receipt-lost-recovered.png')
})

test('IC-008 异步生成刷新后保留待查单任务，手动查单完成归档', async ({ page }) => {
  await loginOwner(page, runtime)
  const simulator = runtime.services.modelSimulator
  const operationsBefore = simulator.operations.length
  const assetsBefore = await projectAssetCount(runtime)
  await selectModel(page, IC008_MODELS.async)
  await fillPrompt(page, '合成 IC-008 异步视频镜头')
  await page.getByTestId('video-aspect-ratio').selectOption('16:9')

  await page.getByTestId('video-submit').click()
  await confirmCost(page)
  await expect(page.getByTestId('video-task-item')).toHaveCount(1, { timeout: 15_000 })
  const task = page.getByTestId('video-task-item').first()
  await expect(task).toHaveAttribute('data-status', 'pending', { timeout: 15_000 })
  const idempotencyKey = await task.getAttribute('data-idempotency-key')
  const invocationId = await task.getAttribute('data-invocation-id')
  assert.ok(idempotencyKey)
  assert.ok(invocationId)
  await expect(task.getByTestId('video-task-collect')).toBeVisible()
  await expect(task.getByTestId('video-result')).toHaveCount(0)
  await expect(page.getByTestId('video-notice')).toContainText('已受理')
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(assetsBefore)
  await captureIc008Screenshot(page, '09-async-pending.png')

  await page.reload({ waitUntil: 'networkidle' })
  const restored = page.getByTestId('video-task-item').first()
  await expect(restored).toHaveCount(1)
  await expect(restored).toHaveAttribute('data-status', 'pending')
  await expect(restored).toHaveAttribute('data-idempotency-key', idempotencyKey)
  await expect(restored).toHaveAttribute('data-invocation-id', invocationId)
  const collectResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/models/generate/video/collect') &&
      (response.request().postDataJSON() as { invocationId?: unknown }).invocationId === invocationId,
  )
  await restored.getByTestId('video-task-collect').click()
  const collectedResponse = await collectResponse
  expect(collectedResponse.status()).toBe(200)
  await expect(restored).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 })
  await expect(restored.getByTestId('video-task-usage')).toContainText('70')
  await expect(restored.getByTestId('video-task-usage')).toContainText('80 微元')
  const result = restored.getByTestId('video-result').first()
  await expect(result).toContainText('生成视频 1')
  await expect(page.getByTestId('video-notice')).toContainText('查单成功')
  const lookupOperations = simulator.operations
    .slice(operationsBefore)
    .filter((operation) => operation.kind === 'lookup')
  assert.equal(lookupOperations.length, 1)
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(assetsBefore + 1)
  await captureIc008Screenshot(page, '10-async-collected.png')
})

test('IC-008 供应商暂时故障后保留同键任务并恢复成功', async ({ page }) => {
  await loginOwner(page, runtime)
  const simulator = runtime.services.modelSimulator
  const operationsBefore = simulator.operations.length
  const requestsBefore = simulator.requests.length
  const assetsBefore = await projectAssetCount(runtime)
  let intercepted = false
  const origin = new URL(page.url()).origin
  await page.route(
    (url) => url.origin === origin && url.pathname.endsWith('/models/generate'),
    async (route) => {
      if (!intercepted && route.request().method() === 'POST') {
        intercepted = true
        simulator.failNext(503, 'SYNTHETIC_UNAVAILABLE')
      }
      await route.fallback()
    },
  )
  await selectModel(page, IC008_MODELS.full)
  await fillPrompt(page, '合成 IC-008 服务故障恢复镜头')
  await page.getByTestId('video-submit').click()
  await confirmCost(page)
  await expect(page.getByTestId('video-task-item')).toHaveCount(1, { timeout: 15_000 })
  const task = page.getByTestId('video-task-item').first()
  await expect(task).toHaveAttribute('data-status', 'recovering', { timeout: 15_000 })
  const idempotencyKey = await task.getAttribute('data-idempotency-key')
  assert.ok(idempotencyKey)
  await expect(task.getByTestId('video-task-error')).toContainText('暂不可用')
  await expect(page.getByTestId('video-notice')).toContainText('提交回执未确认')
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(0)
  expect(holdRequestsOf(simulator, requestsBefore)).toHaveLength(0)
  expect(await projectAssetCount(runtime)).toBe(assetsBefore)
  await captureIc008Screenshot(page, '11-provider-outage-recovering.png')

  await task.getByTestId('video-task-recover').click()
  await confirmCost(page)
  await expect(task).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 })
  await expect(task).toHaveAttribute('data-idempotency-key', idempotencyKey)
  await expect(task.getByTestId('video-task-replayed')).toHaveCount(0)
  await expect(task.getByTestId('video-result').first()).toContainText('生成视频 1')
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(1)
  expect(holdRequestsOf(simulator, requestsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(assetsBefore + 1)
  await captureIc008Screenshot(page, '12-provider-recovered.png')
})

test('IC-008 模型失败保留用量与错误，新幂等键重试生成独立任务', async ({ page }) => {
  await loginOwner(page, runtime)
  const simulator = runtime.services.modelSimulator
  const operationsBefore = simulator.operations.length
  const assetsBefore = await projectAssetCount(runtime)
  await selectModel(page, IC008_MODELS.fail)
  await fillPrompt(page, '合成 IC-008 失败模型镜头')
  await page.getByTestId('video-submit').click()
  await confirmCost(page)
  await expect(page.getByTestId('video-task-item')).toHaveCount(1, { timeout: 15_000 })
  const first = page.getByTestId('video-task-item').first()
  await expect(first).toHaveAttribute('data-status', 'failed', { timeout: 15_000 })
  const firstKey = await first.getAttribute('data-idempotency-key')
  const firstId = await first.getAttribute('data-task-id')
  assert.ok(firstKey)
  assert.ok(firstId)
  await expect(first.getByTestId('video-task-error')).toContainText('MODEL_GENERATION_OUTPUT_INVALID')
  await expect(first.getByTestId('video-task-error')).toContainText('模型生成结果无效')
  await expect(first.getByTestId('video-task-usage')).toContainText('70')
  await expect(first.getByTestId('video-task-usage')).toContainText('80 微元')
  await expect(first.getByTestId('video-result')).toHaveCount(0)
  await expect(page.getByTestId('video-notice')).toHaveAttribute('data-tone', 'error')
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(assetsBefore)
  await captureIc008Screenshot(page, '13-generation-failed.png')

  await first.getByTestId('video-task-retry').click()
  await confirmCost(page)
  await expect(page.getByTestId('video-task-item')).toHaveCount(2, { timeout: 15_000 })
  const retried = page.getByTestId('video-task-item').first()
  await expect(retried).toHaveAttribute('data-status', 'failed', { timeout: 15_000 })
  const retriedKey = await retried.getAttribute('data-idempotency-key')
  const retriedId = await retried.getAttribute('data-task-id')
  assert.ok(retriedKey)
  assert.ok(retriedId)
  assert.notEqual(retriedKey, firstKey)
  assert.notEqual(retriedId, firstId)
  await expect(retried.getByTestId('video-task-usage')).toContainText('80 微元')
  const older = page.getByTestId('video-task-item').nth(1)
  await expect(older).toHaveAttribute('data-idempotency-key', firstKey)
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(2)
  expect(await projectAssetCount(runtime)).toBe(assetsBefore)
  await captureIc008Screenshot(page, '14-failed-retry-new-key.png')
})

test('IC-008 只读角色查看能力模型但不能提交或恢复任务', async ({ page }) => {
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, IC008_VIEWER_EMAIL)
  const generateRequests = modelSubmitRequests(page)
  await gotoVideoPage(page, runtime, false)
  await expect(page.getByTestId('video-role')).toHaveAttribute('data-role', 'viewer')
  // SH-ROLES 的只读用户不能读取提交人的受保护账单。
  await expect(page.getByTestId('video-role')).toHaveText('只读用户')
  await expect(page.getByText(/我的视频账单/u)).toHaveCount(0)
  const history = await page.request.get(
    new URL(
      'api/workbench/workspaces/' +
        runtime.workspaceId +
        '/workbenches/ic/projects/' +
        runtime.projectId +
        '/models/generate/video/orders',
      runtime.services.webBase,
    ).href,
  )
  expect(history.status()).toBe(403)
  await expect(page.getByTestId('video-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('video-readonly-note')).toBeVisible()
  await expect(page.getByTestId('video-readonly-note')).toContainText('当前角色只读')
  await expect(page.getByTestId('video-model-select')).toBeDisabled()
  await expect(page.getByTestId('video-param-prompt')).toBeDisabled()
  const ratio = page.getByTestId('video-aspect-ratio')
  if ((await ratio.count()) > 0) {
    await expect(ratio).toBeDisabled()
  } else {
    await expect(page.getByTestId('video-aspect-ratio-none')).toBeVisible()
    await expect(page.getByTestId('video-model-info')).toContainText('比例：未声明')
  }
  await expect(page.getByTestId('video-count')).toBeDisabled()
  await expect(page.getByTestId('video-reference-add')).toBeDisabled()
  await expect(page.getByTestId('video-submit')).toBeDisabled()
  expect(generateRequests).toEqual([])
  await captureIc008Screenshot(page, '15-viewer-readonly.png')
})

test('CY 项目不展示 AI 视频创作入口，旧链接仍可取消确认、提交和归档', async ({ page }) => {
  const id = await prepareCyProject(runtime)
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, IC008_OWNER_EMAIL)
  const { webBase, modelSimulator } = runtime.services
  await page.goto(webBase + '/workbench/cy?workspaceId=' + runtime.workspaceId)
  const project = page.getByTestId('detail-project-item').filter({ hasText: '合成 CY 视频项目' })
  await expect(project.getByRole('link', { name: '图书工作室' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'AI 视频创作', includeHidden: true })).toHaveCount(0)
  await expect(page.locator('a[href*="/' + id + '/video?"]')).toHaveCount(0)
  await captureIc008Screenshot(page, '16-cy-projects.png')
  await page.goto(webBase + '/workbench/cy/projects/' + id + '/video?workspaceId=' + runtime.workspaceId)
  await expect(page.getByTestId('video-page')).toHaveAttribute('data-workbench', 'cy')
  const before = modelSimulator.operations.length
  await selectModel(page, IC008_MODELS.full)
  await fillPrompt(page, '合成的傍晚')
  await page.getByTestId('video-submit').click()
  await page.getByRole('button', { name: '暂不生成' }).click()
  await expect(page.getByTestId('video-task-item')).toHaveCount(0)
  expect(submitInvocationsOf(modelSimulator, before)).toHaveLength(0)
  await submitExpectSuccess(page)
  expect(submitInvocationsOf(modelSimulator, before)).toHaveLength(1)
  await expect(page.getByText(/我的视频账单 · 最近 1 笔/u)).toBeVisible()
  await captureIc008Screenshot(page, '16-cy-video.png')
  await checkCyVideo(page, runtime, before)
})

async function verifyPlayerLayout(page: import('@playwright/test').Page) {
  const player = page.getByTestId('video-player')
  const node = await player.elementHandle()
  const time = await player.evaluate((el: HTMLVideoElement) => {
    el.pause()
    return el.currentTime
  })
  const grants: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/read-grants') || request.url().includes('/models/generate/'))
      grants.push(request.url())
  })
  for (const name of ['底部', '侧边']) {
    await page.getByRole('button', { name, exact: true }).press('Enter')
    await expect(player).toHaveCount(1)
    expect(await node!.evaluate((el) => el.isConnected)).toBe(true)
    expect(await player.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeCloseTo(time, 2)
  }
  await page.getByTestId('video-preview-close').press('Escape')
  await expect(player).toHaveCount(0)
  await expect(page.getByTestId('video-result-play').first()).toBeFocused()
  expect(grants).toEqual([])
}

test('IC-008 Seedance 单次目录、同用途核价，丢回执刷新仅查原单', async ({ page }) => {
  const requests = captureVideoRequests(page)
  await loginOwner(page, runtime)
  expect(requests.catalogs).toEqual(['?generation=video'])
  const simulator = runtime.services.modelSimulator
  const before = simulator.operations.length
  const captured: Record<string, unknown>[] = []
  await interceptLostReceipt(page, captured)
  await directVideoForm(page, 'seedance')
  await captureIc008Screenshot(page, 'seedance-quote.png')
  await confirmCost(page)
  const task = page.getByTestId('video-task-item').first()
  await expect(task).toHaveAttribute('data-status', 'recovering')
  const key = await task.getAttribute('data-idempotency-key')
  assert.ok(key)
  expect(captured).toHaveLength(1)
  await expectRecoveringAfterReload(page, key, simulator, before)
  await task.getByTestId('video-task-recover').click()
  await expect(task).toHaveAttribute('data-status', 'succeeded')
  await expect(task.getByTestId('video-task-replayed')).toContainText('未重复扣费')
  expect(requests.recovery).toEqual([{ operation: 'video.generate', idempotencyKey: key }])
  expect(submitInvocationsOf(simulator, before)).toHaveLength(1)
  requests.check('seedance')
  await captureIc008Screenshot(page, 'seedance-recovered.png')
})

test('IC-008 已选 HappyWan 撤权后预检拒绝，无核价或投递', async ({ page }) => {
  await checkVideoRevocation(page, runtime)
})

test('IC-008 画布按授权选择专用视频，确认后重开只查原单', async ({ page }) => {
  await checkCanvasVideo(page, runtime)
})
