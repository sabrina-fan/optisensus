import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  ANIMATION_TITLE_V1,
  ANIMATION_TITLE_V2,
  animationScreenshot,
  animationTemplateSnapshot,
  readExternalTemplate,
  updateExternalTemplate,
  type AnimationWebServices,
} from './animation-web-services.mts'

async function login(page: Page, services: AnimationWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openAnimation(page: Page, services: AnimationWebServices): Promise<void> {
  await login(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/animation?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/animation\?workspaceId=/u)
  await expect(page.getByTestId('animation-page')).toBeVisible()
  await expect(page.getByTestId('animation-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('animation-workspace')).toHaveAttribute('data-can-write', 'true')
  const recipe = page.getByTestId('animation-recipe-item')
  await expect(recipe).toHaveCount(1)
  await expect(recipe.first()).toHaveAttribute('data-recipe-id', 'card-motion')
  await expect(recipe.first()).toHaveAttribute('data-recipe-version', '1')
  await expect(recipe.first()).toHaveAttribute('data-engine', 'chromium-static')
  await expect(recipe.first()).toHaveAttribute('data-effect', 'motion-bar')
  await expect(recipe.first()).toHaveAttribute('data-template', 'card@1')
  await expect(recipe.first()).toHaveAttribute('data-audio', 'silent')
  await expect(page.getByTestId('animation-template-select')).toHaveValue(services.templateId)
  await expect(page.getByTestId('animation-template-select')).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('animation-asset-select')).toHaveValue(
    `${services.assetId}:${services.assetVersionId}`,
  )
  await expect(page.getByTestId('animation-width')).toHaveValue('160')
  await expect(page.getByTestId('animation-height')).toHaveValue('90')
  await expect(page.getByTestId('animation-fps')).toHaveValue('2')
  await expect(page.getByTestId('animation-frames')).toHaveValue('2')
  await expect(page.getByTestId('animation-snapshot-count')).toHaveText('0 个快照')
  await expect(page.getByTestId('animation-snapshot-empty')).toBeVisible()
  await expect(page.getByTestId('animation-no-templates')).toHaveCount(0)
  await expect(page.getByTestId('animation-no-assets')).toHaveCount(0)
}

export type SnapshotOne = { snapshotId: string; digest: string; templateHash: string }

export async function createSnapshotOne(page: Page, services: AnimationWebServices): Promise<SnapshotOne> {
  await page.getByTestId('animation-create-snapshot').click()
  await expect(page.getByTestId('animation-notice')).toContainText('已创建参数快照')
  await expect(page.getByTestId('animation-snapshot-count')).toHaveText('1 个快照')
  const item = page.getByTestId('animation-snapshot-item')
  await expect(item).toHaveCount(1)
  await expect(item).toHaveAttribute('data-template-id', services.templateId)
  await expect(item).toHaveAttribute('data-template-version', '1')
  await expect(item).toHaveAttribute('data-effect', 'motion-bar')
  await expect(item).toHaveAttribute('data-recipe', 'card-motion@1')
  await expect(item).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await expect(item).toHaveAttribute('data-active', 'true')
  const detail = page.getByTestId('animation-snapshot-detail')
  await expect(detail).toBeVisible({ timeout: 10000 })
  await expect(detail).toHaveAttribute('data-template-id', services.templateId)
  await expect(detail).toHaveAttribute('data-template-version', '1')
  await expect(detail).toHaveAttribute('data-effect', 'motion-bar')
  await expect(detail).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await expect(detail).toHaveAttribute('data-recipe', 'card-motion@1')
  await expect(detail).toHaveAttribute('data-engine', 'chromium-static')
  await expect(detail).toHaveAttribute('data-render-template', 'card@1')
  const digest = (await detail.getAttribute('data-snapshot-digest')) ?? ''
  assert.match(digest, /^[a-f0-9]{64}$/u)
  await expect(item).toHaveAttribute('data-digest', digest)
  await expect(page.getByTestId('animation-snapshot-title')).toHaveText(ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-snapshot-digest')).toHaveText(digest)
  const freeze = page.getByTestId('animation-template-freeze')
  await expect(freeze).toHaveAttribute('data-template-id', services.templateId)
  await expect(freeze).toHaveAttribute('data-template-version', '1')
  const templateHash = (await freeze.getAttribute('data-template-snapshot-hash')) ?? ''
  assert.match(templateHash, /^[a-f0-9]{64}$/u)
  await expect(item).toHaveAttribute('data-template-snapshot-hash', templateHash)
  await expect(page.getByTestId('animation-template-document')).toContainText(
    'optisensus.animation-template@1',
  )
  await expect(page.getByTestId('animation-template-document')).toContainText(ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-snapshot-timeline')).toContainText('160×90 @ 2fps · 2 帧 · 1s')
  const asset = page.getByTestId('animation-snapshot-asset')
  await expect(asset).toHaveAttribute('data-asset-id', services.assetId)
  await expect(asset).toHaveAttribute('data-version-id', services.assetVersionId)
  await expect(asset).toHaveAttribute('data-sha256', services.assetSha256)
  await expect(page.getByTestId('animation-preview-empty')).toBeVisible()
  await expect(page.getByTestId('animation-final-empty')).toBeVisible()
  await expect(page.getByTestId('animation-consistency')).toHaveAttribute('data-state', 'pending')
  await expect(page.getByTestId('animation-consistency-hint')).toBeVisible()
  await expect(page.getByTestId('animation-consistency-button')).toBeDisabled()
  return {
    snapshotId: (await detail.getAttribute('data-snapshot-id')) ?? '',
    digest,
    templateHash,
  }
}

async function videoState(page: Page, testId: string) {
  return page.getByTestId(testId).evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
      currentTime: element.currentTime,
      src: element.currentSrc,
    }
  })
}

export async function assertVideoPlayable(page: Page, testId: string): Promise<void> {
  const video = page.getByTestId(testId)
  await expect(video).toBeVisible()
  await expect
    .poll(async () => (await videoState(page, testId)).readyState, { timeout: 10000 })
    .toBeGreaterThanOrEqual(2)
  const initial = await videoState(page, testId)
  assert.equal(initial.width, 160)
  assert.equal(initial.height, 90)
  assert.equal(initial.error, null)
  assert.ok(initial.readyState >= 2, `视频应可播放，实际 readyState=${initial.readyState}`)
  assert.ok(initial.duration > 0.5 && initial.duration < 1.5, `实际时长=${initial.duration}`)
  assert.ok(initial.src.length > 0, '视频应使用播放授权地址')
  const start = initial.currentTime
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
  })
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), { timeout: 5000 })
    .toBeGreaterThan(start + 0.05)
  await video.evaluate((node) => (node as HTMLVideoElement).pause())
}

async function allChecksPassed(page: Page, testId: string, count: number, total: number): Promise<void> {
  const checks = page.getByTestId(testId)
  await expect(checks).toHaveCount(count)
  for (const check of await checks.all()) {
    await expect(check).toHaveAttribute('data-passed', 'true')
  }
  assert.equal(count, total)
}

export async function renderPreview(page: Page): Promise<string> {
  await page.getByTestId('animation-preview-button').click()
  const verification = page.getByTestId('animation-preview-verification')
  await expect(verification).toBeVisible({ timeout: 20000 })
  await expect(verification).toHaveAttribute('data-ok', 'true')
  await expect(verification).toHaveAttribute('data-mode', 'preview')
  await expect(verification).toHaveAttribute('data-template-version', '1')
  await expect(verification).toHaveAttribute('data-render-recipe-digest', /^[a-f0-9]{64}$/u)
  const sha = (await verification.getAttribute('data-output-sha256')) ?? ''
  assert.match(sha, /^[a-f0-9]{64}$/u)
  await expect(verification).toHaveAttribute('data-check-count', '17')
  await expect(verification).toHaveAttribute('data-passed-count', '17')
  await expect(verification).toHaveAttribute('data-failed', '')
  await expect(page.getByTestId('animation-preview-verification-summary')).toContainText(
    '核对通过（17/17 项）',
  )
  await allChecksPassed(page, 'animation-verification-check', 17, 17)
  await expect(page.getByTestId('animation-notice')).toContainText('已生成预览渲染，17/17 项核对通过。')
  await expect(page.getByTestId('animation-consistency')).toHaveAttribute('data-state', 'pending')
  await assertVideoPlayable(page, 'animation-preview-video')
  await animationScreenshot(page, '01-snapshot-one-preview.png')
  return sha
}

export async function updateTemplateAndRefresh(page: Page, services: AnimationWebServices): Promise<void> {
  const updated = await updateExternalTemplate(services, {
    templateId: services.templateId,
    expectedVersion: 1,
    snapshot: animationTemplateSnapshot(ANIMATION_TITLE_V2),
  })
  assert.equal(updated.version, 2)
  const storedV1 = await readExternalTemplate(services, services.templateId, 1)
  const storedV2 = await readExternalTemplate(services, services.templateId, 2)
  assert.equal((storedV1.snapshot as Record<string, unknown>).title, ANIMATION_TITLE_V1)
  assert.equal((storedV2.snapshot as Record<string, unknown>).title, ANIMATION_TITLE_V2)
  assert.notEqual(storedV1.snapshotHash, storedV2.snapshotHash)
  await page.getByTestId('animation-refresh').click()
  await expect(page.getByTestId('animation-notice')).toContainText('已刷新配方、模板、素材与快照。')
  const templateSelect = page.getByTestId('animation-template-select')
  await expect(templateSelect).toHaveAttribute('data-version', '2')
  const selectedText = await templateSelect.evaluate(
    (node) => (node as HTMLSelectElement).selectedOptions[0]?.textContent ?? '',
  )
  assert.match(selectedText, /v2/u)
  const detail = page.getByTestId('animation-snapshot-detail')
  await expect(detail).toHaveAttribute('data-template-version', '1')
  await expect(detail).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-snapshot-title')).toHaveText(ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-preview-verification')).toHaveAttribute(
    'data-template-version',
    '1',
  )
  await expect(page.getByTestId('animation-template-document')).toContainText(ANIMATION_TITLE_V1)
}

export async function renderFinalAndVerifyConsistency(
  page: Page,
  previewSha: string,
  expectedTemplateHash: string,
  services: AnimationWebServices,
): Promise<void> {
  await page.getByTestId('animation-final-button').click()
  const verification = page.getByTestId('animation-final-verification')
  await expect(verification).toBeVisible({ timeout: 20000 })
  await expect(verification).toHaveAttribute('data-ok', 'true')
  await expect(verification).toHaveAttribute('data-mode', 'final')
  await expect(verification).toHaveAttribute('data-template-version', '1')
  await expect(verification).toHaveAttribute('data-output-sha256', previewSha)
  await expect(verification).toHaveAttribute('data-passed-count', '17')
  await expect(page.getByTestId('animation-notice')).toContainText('已生成正式渲染，17/17 项核对通过。')
  await assertVideoPlayable(page, 'animation-final-video')
  const consistency = page.getByTestId('animation-consistency')
  await expect(consistency).toHaveAttribute('data-state', 'ok', { timeout: 10000 })
  await expect(consistency).toHaveAttribute('data-ok', 'true')
  await expect(consistency).toHaveAttribute('data-template-id', services.templateId)
  await expect(consistency).toHaveAttribute('data-template-version', '1')
  await expect(consistency).toHaveAttribute('data-template-snapshot-hash', expectedTemplateHash)
  await expect(consistency).toHaveAttribute('data-effect', 'motion-bar')
  await expect(consistency).toHaveAttribute('data-preview-sha256', previewSha)
  await expect(consistency).toHaveAttribute('data-final-sha256', previewSha)
  await expect(consistency).toHaveAttribute('data-preview-render-id', /\S/u)
  await expect(consistency).toHaveAttribute('data-final-render-id', /\S/u)
  await expect(consistency).toHaveAttribute('data-check-count', '11')
  await expect(consistency).toHaveAttribute('data-passed-count', '11')
  await expect(consistency).toHaveAttribute('data-failed', '')
  await expect(page.getByTestId('animation-consistency-summary')).toContainText('一致性核对通过（11/11 项）')
  await allChecksPassed(page, 'animation-consistency-check', 11, 11)
  const previewRenderId = await page
    .getByTestId('animation-preview-verification')
    .getAttribute('data-render-id')
  const finalRenderId = await verification.getAttribute('data-render-id')
  assert.ok(previewRenderId && finalRenderId)
  assert.notEqual(previewRenderId, finalRenderId)
  await animationScreenshot(page, '02-template-v2-old-result-consistent.png')
}

export async function verifyRenderResult(page: Page, mode: 'preview' | 'final'): Promise<void> {
  const button = page.locator(`[data-testid="animation-verify-button"][data-mode="${mode}"]`)
  await expect(button).toBeVisible()
  await button.click()
  const notice = mode === 'preview' ? '预览结果核对通过（17/17 项）。' : '正式结果核对通过（17/17 项）。'
  await expect(page.getByTestId('animation-notice')).toContainText(notice)
  const verification = page.getByTestId(`animation-${mode}-verification`)
  await expect(verification).toHaveAttribute('data-ok', 'true')
  await expect(verification).toHaveAttribute('data-passed-count', '17')
  await expect(verification).toHaveAttribute('data-failed', '')
}

export async function reloadAndVerifyFrozen(
  page: Page,
  previewSha: string,
  expectedTemplateHash: string,
): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('animation-page')).toBeVisible()
  const detail = page.getByTestId('animation-snapshot-detail')
  await expect(detail).toBeVisible({ timeout: 10000 })
  await expect(detail).toHaveAttribute('data-template-version', '1')
  await expect(detail).toHaveAttribute('data-template-snapshot-hash', expectedTemplateHash)
  await expect(detail).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-snapshot-title')).toHaveText(ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-template-select')).toHaveAttribute('data-version', '2')
  await expect(page.getByTestId('animation-preview-verification')).toHaveAttribute(
    'data-output-sha256',
    previewSha,
  )
  await expect(page.getByTestId('animation-final-verification')).toHaveAttribute(
    'data-output-sha256',
    previewSha,
  )
  const consistency = page.getByTestId('animation-consistency')
  await expect(consistency).toHaveAttribute('data-state', 'ok', { timeout: 10000 })
  await expect(consistency).toHaveAttribute('data-template-version', '1')
  await expect(consistency).toHaveAttribute('data-template-snapshot-hash', expectedTemplateHash)
  await assertVideoPlayable(page, 'animation-preview-video')
  await assertVideoPlayable(page, 'animation-final-video')
}
