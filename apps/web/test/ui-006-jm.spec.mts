import { verifyLibraryFailures } from './support/ui-006-upload.mts'
import { captureStudio } from './support/ui-006-capture.mts'
import { dragAndCancel } from './support/ui-006-panel.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'

import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { syntheticPng } from '../../api/test/support/jm-006-http-fixtures.mts'
import { createTourWithOutfits, uploadReference } from './support/jm-008-reference-web-common.mts'
import {
  createGenerationTaskViaApi,
  openGenerationTask,
  seedGeneratedArtifact,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_PROFILE,
  WEB_GEN_ASYNC_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import {
  prepareManualComposedTask,
  prepareAsyncRecoveryTask,
  refreshGenerationViaApi,
  previewRemakeThroughUi,
  confirmRemakeThroughUi,
  downloadSegmentThroughUi,
  submitOperationCount,
  sha256Hex,
} from './support/jm-011-remake-web-flow.mts'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'
import { type JmGenerationAttempt } from '../lib/jm-generation-types.ts'

let services: NarrationWebServices
const dir = '../../.cache/ui-006'
test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.cache/ui-006',
    batch: 'ui006jm',
    label: 'UI-006',
    media: true,
    partSizeBytes: 1_048_576,
  })
  await configureSegmentReviewBudgets(services)
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
})
test.afterAll(async () => {
  await services?.close()
})

async function open(page: Page, writable = true) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services, writable ? services.email : services.viewerEmail)
  await openNarrationPage(page, services, writable)
  return blocked
}

test('即梦 · 新建草稿分镜随文案和键盘选段同步，不产生生成请求', async ({ page }) => {
  const blocked = await open(page)
  const submitted: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/generation/')) submitted.push(r.method())
  })
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('风过山谷')
  const script = page.getByTestId('narration-task-script')
  await script.fill('清晨的风穿过山谷。\n\n阳光落在远处的山脊上。')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: dir + '/draft.png' })
  const preview = page.getByTestId('jm-preview-line')
  await expect(preview).toHaveText('清晨的风穿过山谷。')
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.focus()
  await page.keyboard.press('Enter')
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(preview).toHaveText('阳光落在远处的山脊上。')
  await script.fill('新的第一段')
  await expect(preview).toHaveText('新的第一段')
  await expect(second).toHaveCount(0)
  expect(submitted).toEqual([])
  expect(blocked).toEqual([])
})

test('授权列表加载失败后保留输入，重试不新建任务', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  await page.route(
    '**/jm/models',
    (route) => route.fulfill({ status: 503, json: { message: '服务暂不可用' } }),
    { times: 1 },
  )
  await openNarrationPage(page, services, true)
  await expect(page.getByTestId('narration-load-error')).toBeVisible()
  const script = page.getByTestId('narration-task-script')
  await script.fill('重试时保留这段台词。')
  await page.getByRole('button', { name: '重新加载任务与授权' }).click()
  await expect(page.getByTestId('narration-model-list')).toBeVisible()
  await expect(script).toHaveValue('重试时保留这段台词。')
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  expect(blocked).toEqual([])
})

test('只读入口可折叠侧栏并查看授权，不能写任务或派单', async ({ page }) => {
  const blocked = await open(page, false)
  await expect(page.getByRole('button', { name: '管理人物与音色' })).toBeDisabled()
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('narration-task-generate')).toBeDisabled()
  await page.getByRole('button', { name: /折叠任务/u }).click()
  await page.getByRole('button', { name: /展开任务/u }).click()
  await page.getByRole('link', { name: '模型授权', exact: true }).click()
  await expect(page.getByTestId('narration-models-panel')).toBeInViewport()
  expect(blocked).toEqual([])
})

test('制作台双主题、桌面和窄屏保留输入选段，减少动态效果下可键盘操作', async ({ page }) => {
  const blocked = await open(page)
  await page.getByTestId('narration-task-name').fill('海岸漫游')
  await page.getByTestId('narration-task-script').fill('天边刚泛起鱼肚白。\n沿着海岸，去看第一道晨光。')
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.focus()
  await page.keyboard.press('Space')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme: theme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(second).toBeFocused()
      await expect(second).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('jm-preview-line')).toHaveText('沿着海岸，去看第一道晨光。')
      await expect(second).toHaveCSS('outline-style', 'solid')
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(1)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: dir + '/' + theme + '-' + width + '.png' })
      if (width === 390) {
        await second.scrollIntoViewIfNeeded()
        await page.screenshot({ path: dir + '/' + theme + '-cues.png' })
      }
    }
  }
  expect(blocked).toEqual([])
})

test('报价缺失或模型撤权不可提交，恢复后按当前版本确认费用，保留输入', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '山谷清晨',
    segments: [{ text: '沿着山谷向前走。', duration: 5 }],
    profileKey: WEB_GEN_PROFILE,
  })
  const blocked = await open(page)
  const before = submitOperationCount(services)
  await page.route(
    '**/tasks/' + id + '/budget',
    (route) => route.fulfill({ status: 503, json: { message: '报价不可用' } }),
    { times: 1 },
  )
  await openGenerationTask(page, services, id)
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeDisabled()
  await page.getByTestId('narration-budget-refresh').click()
  await expect(submit).toBeEnabled()
  await expect(submit).toContainText('确认费用')
  await expect(page.getByTestId('jm-price-1')).toContainText('微元')
  const cap = page.getByTestId('narration-budget-cap-input')
  await cap.fill('1')
  await page.getByTestId('narration-budget-cap-save').click()
  await expect(page.getByTestId('jm-price-1')).toContainText('预算')
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('narration-task-script')).toHaveValue('沿着山谷向前走。')
  await cap.fill('5000')
  await page.getByTestId('narration-budget-cap-save').click()
  await expect(submit).toBeEnabled()
  services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'revoked', null)
  try {
    await page.getByTestId('narration-models-refresh').click()
    await expect(page.getByTestId('narration-selected-model-warning')).toContainText('已撤销')
    await expect(submit).toBeDisabled()
    await expect(page.getByTestId('narration-task-script')).toHaveValue('沿着山谷向前走。')
    await page.screenshot({ path: dir + '/revoked.png' })
  } finally {
    services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'active', null)
  }
  await page.getByTestId('narration-models-refresh').click()
  await expect(submit).toBeEnabled()
  expect(submitOperationCount(services)).toBe(before)
  expect(blocked).toEqual([])
})

const capture = captureStudio(() => services, dir)
capture('回执 · 已成段锁定人物音色与参考，成片可回看下载，仅确认后重做指定段', async ({ studio: page }) => {
  const { taskId, composition } = await prepareManualComposedTask(services, {
    name: '两段合成与重做',
    red4: syntheticClip({ color: 'red', seconds: 4 }),
    blue4: syntheticClip({ color: 'blue', seconds: 4 }),
  })
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('jm-reference-locked')).toBeVisible()
  await expect(page.getByTestId('narration-library-select')).toBeDisabled()
  await expect(page.getByTestId('narration-wardrobe')).toBeDisabled()
  await expect(page.getByRole('button', { name: '管理人物与音色' })).toBeDisabled()
  await expect(page.getByTestId('jm-ref-person-input')).toBeDisabled()
  await page.getByTestId('segment-preview-button-0').click()
  await expect(page.getByTestId('segment-preview-player-0')).toBeVisible()
  await page.getByTestId('final-preview-button-' + composition.compositionId).click()
  await expect(page.getByTestId('final-preview-player')).toBeVisible()
  await page.getByTestId('final-preview-player').scrollIntoViewIfNeeded()
  await page.screenshot({ path: dir + '/final.png' })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('final-download-button-' + composition.compositionId).click(),
  ])
  const { readFile } = await import('node:fs/promises')
  expect(sha256Hex(await readFile(await download.path()))).toBe(composition.output.sha256)
  const before = submitOperationCount(services)
  const preview = await previewRemakeThroughUi(page, taskId, 1)
  expect(preview.eligible).toBe(true)
  expect(submitOperationCount(services)).toBe(before)
  await page.getByTestId('narration-remake-confirm-1').scrollIntoViewIfNeeded()
  await page.screenshot({ path: dir + '/remake.png' })
  const response = await confirmRemakeThroughUi(page, taskId, 1, 200)
  const { attempt } = (await response.json()) as { attempt: JmGenerationAttempt }
  expect(attempt.status).toBe('succeeded')
  seedGeneratedArtifact(services, attempt)
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  expect((await downloadSegmentThroughUi(page, 1)).bytes.length).toBeGreaterThan(0)
  expect(submitOperationCount(services)).toBe(before + 1)
})

capture('带看 · 场景带看规划、分段编辑与任务切换隔离', async ({ studio: page }) => {
  await openNarrationPage(page, services, true)
  const id = await createTourWithOutfits(page)
  const selected = page.getByTestId('narration-task-item').and(page.locator('[aria-current="true"]'))
  await expect(selected).toBeVisible()
  await selected.scrollIntoViewIfNeeded()
  await page.screenshot({ path: dir + '/tour-list.png' })
  const title = selected.getByText('JM-008 合成参考带看任务', { exact: true })
  await expect(title).toBeVisible()
  expect(
    await title.evaluate((node) => node.clientWidth / parseFloat(getComputedStyle(node).fontSize)),
  ).toBeGreaterThanOrEqual(5)
  await page.getByTestId('tour-settings-panel').scrollIntoViewIfNeeded()
  await page.screenshot({ path: dir + '/tour.png' })
  const segment = page.getByTestId('narration-segment-text-0')
  await segment.fill('走进海边的客厅。')
  await expect(page.getByTestId('jm-preview-line')).toHaveText('走进海边的客厅。')
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-script')).toHaveValue('')
  await expect(page.getByTestId('jm-preview-line')).not.toContainText('海边的客厅')
  await page.locator('[data-testid="narration-task-item"][data-task-id="' + id + '"]').click()
  await expect(page.getByTestId('narration-task-kind')).toHaveValue('tour')
  await expect(segment).toHaveValue('走进海边的客厅。')
  await page.reload()
  await page.locator('[data-testid="narration-task-item"][data-task-id="' + id + '"]').click()
  await expect(segment).toHaveValue('走进海边的客厅。')
})

test('重开待核对任务只查原单，查单成功后已花费任务锁素材', async ({ page }) => {
  const { taskId, pending } = await prepareAsyncRecoveryTask(services, WEB_GEN_ASYNC_PROFILE, {
    name: '待核对的第二天',
    idempotencyKey: 'ui006-recover',
  })
  services.simulator.failNext(403, 'MODEL_AUTHORIZATION_REVOKED')
  const { attempt } = await refreshGenerationViaApi(services, taskId, { attemptId: pending.attemptId })
  expect(attempt.status).toBe('uncertain')
  const before = submitOperationCount(services)
  const blocked = await open(page)
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-submit-1')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-uncertain-1')).toBeVisible()
  await page.reload()
  await openGenerationTask(page, services, taskId)
  const [result] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/generation/refresh') && r.request().method() === 'POST'),
    page.getByTestId('narration-generation-refresh-1').click(),
  ])
  const receipt = (await result.json()) as { attempt: JmGenerationAttempt }
  expect(receipt.attempt.attemptId).toBe(pending.attemptId)
  expect(receipt.attempt.status).toBe('succeeded')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('jm-reference-locked')).toBeVisible()
  await expect(page.getByTestId('narration-apply-library')).toBeDisabled()
  expect(submitOperationCount(services)).toBe(before)
  expect(blocked).toEqual([])
})

capture('制作台 · 公共入口按项目打开，折叠与调整宽度不丢选段', async ({ studio: page }) => {
  await page.goto(services.webBase + '/workbench/jm?workspaceId=' + services.workspaceId)
  const link = page.getByTestId('jm-start-project').first()
  await expect(link).toHaveAttribute(
    'href',
    '/workbench/jm/projects/' + services.projectId + '/narration?workspaceId=' + services.workspaceId,
  )
  await link.click()
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('沙丘之上')
  await page.getByTestId('narration-task-script').fill('日落时风从沙丘那头吹来。\n沿着山脊，望见远方的海。')
  const handle = page.getByRole('separator', { name: '调整任务侧栏宽度' })
  await handle.focus()
  const start = Number(await handle.getAttribute('aria-valuenow'))
  await dragAndCancel(page, handle, start, dir)
  await handle.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', String(start + 10))
  await handle.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', String(start))
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.click()
  await page.getByRole('button', { name: '折叠任务侧栏' }).click()
  await page.getByRole('button', { name: '展开任务侧栏' }).click()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('jm-preview-line')).toHaveText('沿着山脊，望见远方的海。')
})

capture('人物音色 · 按项目创建、上传、预览、默认、改名与回收恢复', async ({ studio: page }) => {
  await openNarrationPage(page, services, true)
  const trigger = page.getByRole('button', { name: '管理人物与音色' })
  await trigger.click()
  const library = page.getByRole('dialog', { name: '人物与音色素材库' })
  await library.getByLabel('新素材名称').fill('浅海旁白')
  await expect(library.getByLabel('允许发送给授权模型')).not.toBeChecked()
  await library.getByLabel('允许发送给授权模型').check()
  await library.getByRole('button', { name: '创建素材' }).click()
  await expect(library.getByLabel('管理素材')).toHaveValue(/.+/u)
  const video = syntheticClip({ color: 'blue', seconds: 4 })
  for (const role of ['人物', '音色']) {
    await library
      .getByLabel(role + '文件')
      .setInputFiles({ name: role + '.mp4', mimeType: 'video/mp4', buffer: video })
    await library.getByRole('button', { name: '上传' + role }).click()
    await expect(library.getByRole('button', { name: '预览' + role })).toBeEnabled()
  }
  await library.getByRole('button', { name: '预览人物' }).click()
  await expect(library.locator('video')).toBeVisible()
  await expect
    .poll(() =>
      library
        .locator('video')
        .evaluate((video) => (video instanceof HTMLVideoElement ? video.videoWidth : 0)),
    )
    .toBeGreaterThan(0)
  await page.screenshot({ path: dir + '/library.png' })
  await library.getByRole('button', { name: '设为默认' }).click()
  await expect(library.getByRole('button', { name: '取消默认' })).toBeEnabled()
  await library.getByLabel('修改名称').fill('浅海旁白二版')
  await library.getByRole('button', { name: '保存名称' }).click()
  await expect(library.getByLabel('管理素材').locator('option:checked')).toContainText('浅海旁白二版')
  await library.getByRole('button', { name: '移入素材回收站' }).click()
  await library.getByRole('button', { name: '确认移入' }).click()
  await library.getByRole('button', { name: '恢复 浅海旁白二版' }).click()
  await expect(library.getByLabel('管理素材').locator('option:checked')).toContainText('浅海旁白二版')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
})

test('切走后旧参考预览的迟到拒绝不污染新草稿', async ({ page }) => {
  const blocked = await open(page)
  await createTourWithOutfits(page)
  await uploadReference(page, 'product', {
    name: 'product.png',
    mimeType: 'image/png',
    buffer: syntheticPng(400, 400, [200, 100, 40]),
  })
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r1')
  const path = '**/references/product/read-grants'
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(path, async (route) => {
    await gate
    await route.fulfill({ status: 403, json: { code: 'DENIED', message: '旧任务预览授权失效' } })
  })
  await Promise.all([page.waitForRequest(path), page.getByTestId('jm-ref-product-preview').click()])
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  const notice = page.getByTestId('narration-notice')
  await expect(notice).toHaveCount(0)
  const pending = page.waitForResponse(path)
  release()
  const denied = await pending
  expect(denied.status()).toBe(403)
  await denied.finished()
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  await expect(notice).toHaveCount(0)
  await expect(page.getByTestId('jm-ref-product-preview-media')).toHaveCount(0)
  expect(blocked).toEqual([])
})

test('素材库上传过期、撤权或登记错库时不重投、不泄露、不显示成功', async ({ page }) => {
  const blocked = await open(page)
  await verifyLibraryFailures(page)
  await page.screenshot({ path: dir + '/upload-denied.png' })
  expect(blocked).toEqual([])
})
