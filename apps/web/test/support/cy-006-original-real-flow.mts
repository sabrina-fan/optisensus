import assert from 'node:assert/strict'
import { expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { openEditApprovals } from './cy-006-edit-approval-layout-flow.mts'
import type { EditApprovalWebServices } from './cy-006-edit-approval-web-services.mts'

type RealFixtures = {
  short: { assetId: string; versionId: string }
}

export async function waitVideo(page: Page): Promise<ReturnType<Page['getByLabel']>> {
  const video = page.getByLabel('原片预览')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((node) => (node as HTMLVideoElement).readyState)).toBeGreaterThan(0)
  return video
}

export async function openOriginalWorkspace(
  browser: Browser,
  services: EditApprovalWebServices,
): Promise<{ page: Page; blocked: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, serviceWorkers: 'block' })
  const blocked: string[] = []
  await blockExternal(page, new URL(services.webBase).origin, blocked, [
    new URL(services.platform.url).origin,
    new URL(services.apiBase).origin,
  ])
  await openEditApprovals(page, services)
  return { page, blocked }
}

async function assertPlayableClip(page: Page, testId: string, expectedSeconds: number) {
  const video = page.getByTestId(testId)
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).readyState), {
      timeout: 90000,
    })
    .toBeGreaterThanOrEqual(2)
  const initial = await video.evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      duration: element.duration,
      error: element.error?.message ?? null,
      currentTime: element.currentTime,
    }
  })
  assert.equal(initial.error, null)
  assert.ok(
    Math.abs(initial.duration - expectedSeconds) < 0.6,
    `预期时长约 ${expectedSeconds} 秒，实际 ${initial.duration}`,
  )
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
  })
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime))
    .toBeGreaterThan(initial.currentTime + 0.05)
  await video.evaluate((node) => (node as HTMLVideoElement).pause())
}

async function openRealOriginalPage(
  browser: Browser,
  services: EditApprovalWebServices,
  fixtures: RealFixtures,
): Promise<{ page: Page; blocked: string[]; editId: string }> {
  const { page, blocked } = await openOriginalWorkspace(browser, services)
  await expect(page.getByTestId('edit-create-button')).toBeEnabled()
  await page.getByLabel('审批类型').selectOption('original')
  await page
    .getByTestId('edit-original-select')
    .selectOption(fixtures.short.assetId + ':' + fixtures.short.versionId)
  await waitVideo(page)
  await expect(page.getByTestId('edit-original-duration')).toContainText('不足 12 秒')
  await page.getByTestId('edit-original-create').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已创建审批流程', { timeout: 30000 })
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'screenshots')
  await expect(detail).toHaveAttribute('data-version', '1')
  await expect(detail).toHaveAttribute('data-mode', 'layouts')
  await expect(page.getByTestId('edit-original-binding')).toContainText('原片 0.00 秒–9.00 秒')
  await expect(page.getByTestId('edit-candidate')).toHaveCount(3)
  const editId = await detail.getAttribute('data-edit-id')
  assert.ok(editId, '审批详情缺少编辑编号')
  return { page, blocked, editId }
}

async function approveRealSample(page: Page): Promise<void> {
  await page.locator('[data-testid="edit-select-layout"][data-slot="B"]').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认截图并生成样片', {
    timeout: 120000,
  })
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'sample')
  await expect(detail).toHaveAttribute('data-version', '2')
  await expect(page.getByTestId('edit-candidate-locked')).toHaveCount(1)
  await expect(page.getByTestId('edit-sample-verification')).toHaveAttribute('data-ok', 'true')
  await assertPlayableClip(page, 'edit-sample-video', 9)
}

async function approveRealFinal(page: Page, screenshotPath: string): Promise<void> {
  await page.getByTestId('edit-approve-sample-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认样片并生成成片', {
    timeout: 120000,
  })
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'final')
  await expect(detail).toHaveAttribute('data-version', '3')
  await expect(page.getByTestId('edit-final-verification')).toHaveAttribute('data-ok', 'true')
  await assertPlayableClip(page, 'edit-final-video', 9)
  await expect(page.getByTestId('edit-approval-record')).toHaveCount(2)
  await page.screenshot({ path: screenshotPath, fullPage: true })
}

async function verifyRealBackend(
  services: EditApprovalWebServices,
  fixtures: RealFixtures,
  editId: string,
): Promise<void> {
  const response = await fetch(
    services.apiBase +
      '/v1/workbench/workspaces/' +
      services.workspaceId +
      '/workbenches/cy/projects/' +
      services.projectId +
      '/edits/' +
      editId,
    { headers: { Cookie: services.cookie } },
  )
  const text = await response.text()
  assert.equal(response.status, 200, text)
  type RealEditDetail = {
    binding: {
      original: {
        assetId: string
        versionId: string
        sampleRange: {
          startSeconds: number
          endSeconds: number
          startFrame: number
          endFrame: number
        }
      }
    }
    stage: string
    sample?: { flowVersion: number; outputSha256: string }
    final?: { flowVersion: number; outputSha256: string }
  }
  const edit = (JSON.parse(text) as { edit: RealEditDetail }).edit
  assert.equal(edit.binding.original.assetId, fixtures.short.assetId)
  assert.equal(edit.binding.original.versionId, fixtures.short.versionId)
  assert.deepEqual(edit.binding.original.sampleRange, {
    startSeconds: 0,
    endSeconds: 9,
    startFrame: 0,
    endFrame: 90,
  })
  assert.equal(edit.stage, 'final')
  assert.equal(edit.sample?.flowVersion, 1)
  assert.equal(edit.final?.flowVersion, 2)
  assert.ok(edit.sample?.outputSha256)
  assert.ok(edit.final?.outputSha256)
}

export async function runRealOriginalFlow(
  browser: Browser,
  services: EditApprovalWebServices,
  fixtures: RealFixtures,
  screenshotPath: string,
): Promise<void> {
  const { page, blocked, editId } = await openRealOriginalPage(browser, services, fixtures)
  try {
    await approveRealSample(page)
    await approveRealFinal(page, screenshotPath)
    assert.deepEqual(blocked, [])
    await verifyRealBackend(services, fixtures, editId)
  } finally {
    await page.close()
  }
}
