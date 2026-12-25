import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  ANIMATION_FORBIDDEN_TEMPLATE_NAME,
  ANIMATION_FORBIDDEN_TITLE,
  ANIMATION_TITLE_V1,
  ANIMATION_TITLE_V2,
  animationScreenshot,
  animationTemplateSnapshot,
  createExternalTemplate,
  listExternalSnapshots,
  type AnimationWebServices,
} from './animation-web-services.mts'
import { assertVideoPlayable } from './cy-003-animation-flow.mts'

export async function rejectForbiddenRecipe(page: Page, services: AnimationWebServices): Promise<void> {
  const forbidden = await createExternalTemplate(services, {
    name: ANIMATION_FORBIDDEN_TEMPLATE_NAME,
    snapshot: animationTemplateSnapshot(ANIMATION_FORBIDDEN_TITLE, {
      recipe: { id: 'remotion-card', version: 1 },
    }),
  })
  const beforeSnapshots = await listExternalSnapshots(services, services.projectId)
  assert.equal(beforeSnapshots.length, 1)
  await page.getByTestId('animation-refresh').click()
  await expect(page.getByTestId('animation-notice')).toContainText('已刷新配方、模板、素材与快照。')
  const templateSelect = page.getByTestId('animation-template-select')
  const forbiddenOption = templateSelect.locator(`option[value="${forbidden.templateId}"]`)
  await expect(forbiddenOption).toHaveCount(1)
  await templateSelect.selectOption(forbidden.templateId)
  const beforeRequests = services.platform.requests.length
  await page.getByTestId('animation-create-snapshot').click()
  const error = page.getByTestId('animation-error')
  await expect(error).toBeVisible({ timeout: 10000 })
  await expect(error).toContainText('动画配方未获授权')
  await expect(error).toContainText('ANIMATION_RECIPE_FORBIDDEN')
  await expect(page.getByTestId('animation-snapshot-count')).toHaveText('1 个快照')
  await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(1)
  const afterSnapshots = await listExternalSnapshots(services, services.projectId)
  assert.equal(afterSnapshots.length, beforeSnapshots.length)
  assert.equal(services.platform.requests.length, beforeRequests)
  const detail = page.getByTestId('animation-snapshot-detail')
  await expect(detail).toHaveAttribute('data-template-version', '1')
  await expect(detail).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await animationScreenshot(page, '03-forbidden-recipe-rejected.png')
  await templateSelect.selectOption(services.templateId)
}

async function assertOldSnapshotRetained(
  page: Page,
  old: { snapshotId: string; digest: string; previewSha: string },
): Promise<void> {
  const detail = page.getByTestId('animation-snapshot-detail')
  const oldItem = page.locator(
    `[data-testid="animation-snapshot-item"][data-snapshot-id="${old.snapshotId}"]`,
  )
  await expect(oldItem).toHaveAttribute('data-template-version', '1')
  await expect(oldItem).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await oldItem.click()
  await expect(detail).toHaveAttribute('data-snapshot-id', old.snapshotId)
  await expect(detail).toHaveAttribute('data-template-version', '1')
  await expect(detail).toHaveAttribute('data-title', ANIMATION_TITLE_V1)
  await expect(detail).toHaveAttribute('data-snapshot-digest', old.digest)
  await expect(oldItem).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('animation-template-document')).toContainText(ANIMATION_TITLE_V1)
  await expect(page.getByTestId('animation-preview-verification')).toHaveAttribute(
    'data-output-sha256',
    old.previewSha,
  )
  await expect(page.getByTestId('animation-final-verification')).toHaveAttribute(
    'data-output-sha256',
    old.previewSha,
  )
  const consistency = page.getByTestId('animation-consistency')
  await expect(consistency).toHaveAttribute('data-state', 'ok', { timeout: 10000 })
  await expect(consistency).toHaveAttribute('data-template-version', '1')
  await expect(consistency).toHaveAttribute('data-preview-sha256', old.previewSha)
  await expect(consistency).toHaveAttribute('data-final-sha256', old.previewSha)
  await assertVideoPlayable(page, 'animation-preview-video')
  await animationScreenshot(page, '05-old-snapshot-retained.png')
}

export async function createSnapshotTwoAndCheckRetention(
  page: Page,
  services: AnimationWebServices,
  old: { snapshotId: string; digest: string; previewSha: string },
): Promise<void> {
  await expect(page.getByTestId('animation-template-select')).toHaveAttribute('data-version', '2')
  await page.getByTestId('animation-create-snapshot').click()
  await expect(page.getByTestId('animation-notice')).toContainText('已创建参数快照')
  await expect(page.getByTestId('animation-snapshot-count')).toHaveText('2 个快照')
  await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(2)
  const active = page.locator('[data-testid="animation-snapshot-item"][data-active="true"]')
  await expect(active).toHaveAttribute('data-template-version', '2')
  await expect(active).toHaveAttribute('data-title', ANIMATION_TITLE_V2)
  await expect(active).toHaveAttribute('data-recipe', 'card-motion@1')
  const secondDigest = (await active.getAttribute('data-digest')) ?? ''
  assert.match(secondDigest, /^[a-f0-9]{64}$/u)
  assert.notEqual(secondDigest, old.digest)
  const detail = page.getByTestId('animation-snapshot-detail')
  await expect(detail).toHaveAttribute('data-template-version', '2')
  await expect(detail).toHaveAttribute('data-title', ANIMATION_TITLE_V2)
  await expect(detail).toHaveAttribute('data-snapshot-digest', secondDigest)
  await expect(page.getByTestId('animation-snapshot-title')).toHaveText(ANIMATION_TITLE_V2)
  await expect(page.getByTestId('animation-template-document')).toContainText(ANIMATION_TITLE_V2)
  await expect(page.getByTestId('animation-template-freeze')).toHaveAttribute('data-template-version', '2')
  await expect(page.getByTestId('animation-preview-empty')).toBeVisible()
  await expect(page.getByTestId('animation-final-empty')).toBeVisible()
  await page.getByTestId('animation-preview-button').click()
  const verification = page.getByTestId('animation-preview-verification')
  await expect(verification).toBeVisible({ timeout: 20000 })
  await expect(verification).toHaveAttribute('data-ok', 'true')
  await expect(verification).toHaveAttribute('data-template-version', '2')
  const secondSha = (await verification.getAttribute('data-output-sha256')) ?? ''
  assert.match(secondSha, /^[a-f0-9]{64}$/u)
  assert.notEqual(secondSha, old.previewSha)
  await assertVideoPlayable(page, 'animation-preview-video')
  await expect(page.getByTestId('animation-consistency')).toHaveAttribute('data-state', 'pending')
  await animationScreenshot(page, '04-snapshot-two-v2-preview.png')
  await assertOldSnapshotRetained(page, old)
}
