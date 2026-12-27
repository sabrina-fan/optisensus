import { expect, test, type Page } from '@playwright/test'
import { syntheticMp4, syntheticPng } from '../../api/test/support/jm-006-http-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  expectNotice,
  loginNarration,
  waitNarrationPage,
  type NarrationTraffic,
} from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const SCRIPT =
  '欢迎来到今天的连续口播合成测试，我们先说明本次拍摄的核心主题与结构。' +
  '第一段需要交代人物身份、目标服装以及安静明亮的米色客厅场景细节。' +
  '第二段请严格延续第一段尾帧中的固定机位、光线方向和人物站位姿势。' +
  '中间讲述时保持语速自然稳定，吐字清晰连贯，不要添加字幕贴纸或背景音乐。' +
  '最后一句自然收声并保持眼神交流，让整段连续口播的接缝显得干净流畅。'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.scratch/delivery/evidence/JM-006',
    label: 'JM-006',
    batch: 'jm006web',
    email: 'web-jm-006-owner@example.test',
    viewerEmail: 'web-jm-006-viewer@example.test',
    media: true,
  })
})

test.afterAll(async () => {
  await services?.close()
})

function recordPromptTraffic(page: Page): NarrationTraffic {
  const requests: { method: string; url: string }[] = []
  const responses: { url: string; status: number; body: string }[] = []
  const pending: Promise<void>[] = []
  page.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url() })
  })
  page.on('response', (response) => {
    const method = response.request().method()
    const url = response.url()
    const contentType = (response.headers()['content-type'] ?? '').toLowerCase()
    const readable =
      method !== 'OPTIONS' &&
      !url.startsWith(services.assetsBase) &&
      (contentType.includes('json') || contentType.includes('text') || contentType.includes('html'))
    if (!readable) return
    pending.push(
      response
        .text()
        .then((body) => {
          responses.push({ url, status: response.status(), body })
        })
        .catch(() => undefined),
    )
  })
  return {
    requests,
    responses,
    flush: async () => {
      await Promise.allSettled(pending)
    },
    adminRequests: () =>
      requests.filter((request) => new URL(request.url).pathname.includes('/models/admin')),
    allText: () => responses.map((response) => response.body).join('\n'),
  }
}

async function openOwner(page: Page): Promise<{ blocked: string[]; traffic: NarrationTraffic }> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordPromptTraffic(page)
  await loginNarration(page, services)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, true)
  return { blocked, traffic }
}

async function createPromptTask(page: Page): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('合成连续口播提示词任务')
  await page.getByTestId('narration-task-script').fill(SCRIPT)
  await page.getByTestId('narration-task-scene').fill('安静的米色客厅')
  await page.getByTestId('narration-task-speed').fill('4')
  await page.getByTestId('narration-task-budget').fill('200')
  await page.getByTestId('narration-duration-source').selectOption('text')
  await page.getByTestId('narration-expected-seconds').fill('38')
  await page.getByTestId('narration-model-select').selectOption('video-primary')
  await page.getByTestId('model-param-prompt').fill('合成主模型提示')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  const taskId = await page.getByTestId('narration-task-item').first().getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await expect(page.getByTestId('narration-prompt-row-1')).toBeVisible()
  await expect(page.getByTestId('narration-prompt-row-2')).toBeVisible()
  await expect(page.getByTestId('narration-prompt-tail-ref-2')).toHaveText('引用第一段尾帧')
  await expect(page.getByTestId('narration-prompt-text-1')).toHaveValue(/固定机位中近景/u)
  await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(/始终引用第一段尾帧/u)
  await expect(page.getByTestId('narration-prompt-limits')).toContainText('待联调核验')
  await page.getByTestId('narration-prompts-panel').scrollIntoViewIfNeeded()
  await services.screenshot(page, '01-auto-prompts-tripod-v1.png')
  return taskId!
}

async function verifyEditBoundsAndHistory(page: Page): Promise<void> {
  await page.getByTestId('narration-shooting-mode').selectOption('selfie')
  await page.getByTestId('narration-wardrobe').fill('浅灰针织衫')
  const custom = '自定义第1段口播提示词，保持人物身份与自然光一致。'
  await page.getByTestId('narration-prompt-text-1').fill(custom)
  await clickAndAwait(page, page.getByTestId('narration-prompts-save'), 'PUT', '/prompts', 200)
  await expectNotice(page, 'ok', '提示词与拍摄约束已保存（v2）')
  await expect(page.getByTestId('narration-prompt-text-1')).toHaveValue(custom)
  await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(/延续第一段尾帧已有的持机高度/u)
  // shooting.py 的续段还要求保持纽扣。网页版应完整保留该约束。
  await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(
    /保持服装款式、颜色、纽扣、配饰与左右位置/u,
  )
  await expect(page.getByTestId('narration-prompt-history')).toBeVisible()
  await services.screenshot(page, '02-selfie-custom-prompt-v2.png')

  // Over-limit edit (14,501 UTF-16 units) must fail and preserve v2.
  const overText = `${'😀'.repeat(7250)}x`
  await page.getByTestId('narration-prompt-text-1').fill(overText)
  await expect(page.getByTestId('narration-prompt-count-1')).toContainText('14501 / 14500')
  await clickAndAwait(page, page.getByTestId('narration-prompts-save'), 'PUT', '/prompts', 422)
  await expectNotice(page, 'error', '14501字符')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await services.screenshot(page, '03-over-limit-rejected-v2.png')

  // Restore auto prompt on segment 1.
  await clickAndAwait(page, page.getByTestId('narration-prompt-reset-1'), 'PUT', '/prompts', 200)
  await expectNotice(page, 'ok', '第 1 段已恢复自动提示词（v3）')
  await expect(page.getByTestId('narration-prompt-text-1')).toHaveValue(/手持自拍口播/u)
}

async function latestProbedVersionId(): Promise<string> {
  const probes = services.mediaSimulator!.requests.filter((r) => r.path.includes('/media/probe'))
  const body = probes.at(-1)?.body as { assetVersionId?: string } | undefined
  expect(body?.assetVersionId).toBeTruthy()
  return body!.assetVersionId!
}

async function verifyTailFrameWorkflow(page: Page): Promise<void> {
  services.mediaSimulator!.setProbeOverride({
    width: 720,
    height: 1280,
    durationPts: 5000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
  const completeWaitA = page.waitForResponse(
    (res) => res.url().includes('/first-segment/complete') && res.request().method() === 'POST',
  )
  await page.getByTestId('narration-first-segment-input').setInputFiles({
    name: 'first-720p-a.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticMp4('web-source-a'),
  })
  expect((await completeWaitA).status()).toBe(200)
  await expectNotice(page, 'ok', '已绑定首段视频（v4）')
  const verA = await latestProbedVersionId()
  services.mediaSimulator!.setFrameFixture(verA, {
    bytes: syntheticPng(720, 1280, [48, 120, 210]),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  await clickAndAwait(page, page.getByTestId('narration-extract-tail-frame'), 'POST', '/tail-frame', 200)
  await expectNotice(page, 'ok', '已提取同尺寸 PNG 尾帧（v5）')
  await expect(page.getByTestId('narration-tail-frame-status')).toHaveText('缓存有效')
  await expect(page.getByTestId('narration-tail-frame-image')).toBeVisible()
  await page.getByTestId('narration-tail-frame-section').scrollIntoViewIfNeeded()
  await services.screenshot(page, '04-tail-frame-extracted-v5.png')

  // Repeated extraction reuses cache without version bump.
  await clickAndAwait(page, page.getByTestId('narration-extract-tail-frame'), 'POST', '/tail-frame', 200)
  await expectNotice(page, 'ok', '已命中同尺寸 PNG 尾帧缓存')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v5')

  // Replace first segment -> invalidates cache and hides old image.
  const completeWaitB = page.waitForResponse(
    (res) => res.url().includes('/first-segment/complete') && res.request().method() === 'POST',
  )
  await page.getByTestId('narration-first-segment-input').setInputFiles({
    name: 'first-720p-b.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticMp4('web-source-b'),
  })
  expect((await completeWaitB).status()).toBe(200)
  await expectNotice(page, 'ok', '已更换首段视频，旧尾帧缓存已失效（v6）')
  await expect(page.getByTestId('narration-tail-frame-status')).toHaveText('待提取')
  await expect(page.getByTestId('narration-tail-frame-invalidated')).toContainText('已失效')
  await expect(page.getByTestId('narration-tail-frame-image')).toHaveCount(0)
  await services.screenshot(page, '05-tail-frame-invalidated-v6.png')
}

test('逐段提示词编辑、14500 UTF-16 越界保留旧值、尾帧提取复用与换首段失效', async ({ page }) => {
  const { blocked, traffic } = await openOwner(page)
  await createPromptTask(page)
  await verifyEditBoundsAndHistory(page)
  await verifyTailFrameWorkflow(page)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('只读角色可查看逐段提示词与尾帧状态，所有修改与上传入口禁用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordPromptTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, false)
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await expect(page.getByTestId('narration-shooting-mode')).toBeDisabled()
  await expect(page.getByTestId('narration-wardrobe')).toBeDisabled()
  await expect(page.getByTestId('narration-prompt-text-1')).toBeDisabled()
  await expect(page.getByTestId('narration-prompts-save')).toBeDisabled()
  await expect(page.getByTestId('narration-first-segment-input')).toBeDisabled()
  await expect(page.getByTestId('narration-extract-tail-frame')).toBeDisabled()
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  await page.getByTestId('narration-prompts-panel').scrollIntoViewIfNeeded()
  await services.screenshot(page, '06-viewer-readonly.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
