import { expect, type Page } from '@playwright/test'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import {
  IC008_ASSETS,
  IC008_MODELS,
  IC008_OWNER_EMAIL,
  blockLocal,
  gotoVideoPage,
  type VideoRuntime,
} from './ic-008-video-runtime.mts'

export type GenerateBodyRecorder = {
  preflightBodies: unknown[]
  submitBodies: unknown[]
}

export type VideoInvocationBefore = {
  operationsBefore: number
  requestsBefore: number
}

export async function loginOwner(page: Page, runtime: VideoRuntime): Promise<void> {
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, IC008_OWNER_EMAIL)
  await gotoVideoPage(page, runtime)
}

export async function selectModel(page: Page, profileKey: string): Promise<void> {
  await page.getByTestId('video-model-select').selectOption(profileKey)
  await expect(page.getByTestId('video-model-select')).toHaveValue(profileKey)
}

export async function addReference(page: Page, index: number, role: string, assetId: string): Promise<void> {
  await page.getByTestId('video-reference-add').click()
  await expect(page.getByTestId('video-reference-row')).toHaveCount(index + 1)
  await page.getByTestId('video-reference-role').nth(index).selectOption(role)
  await page.getByTestId('video-reference-asset').nth(index).selectOption(assetId)
  const row = page.getByTestId('video-reference-row').nth(index)
  await expect(row).toHaveAttribute('data-role', role)
  await expect(row).toHaveAttribute('data-asset-id', assetId)
}

export async function fillPrompt(page: Page, prompt: string): Promise<void> {
  await page.getByTestId('video-param-prompt').fill(prompt)
}

export async function openVideoEntry(page: Page, runtime: VideoRuntime): Promise<void> {
  await page.goto(`${runtime.services.webBase}/workbench/ic?workspaceId=${runtime.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  const entry = page.getByTestId('detail-ic-video-link')
  await expect(entry).toHaveText('AI 视频创作')
  await expect(entry).toHaveAttribute(
    'href',
    `/workbench/ic/projects/${runtime.projectId}/video?workspaceId=${runtime.workspaceId}`,
  )
  await entry.click()
  const videoPage = page.getByTestId('video-page')
  await expect(videoPage).toBeVisible({ timeout: 15_000 })
  await expect(videoPage).toHaveAttribute('data-workbench', 'ic')
  await expect(videoPage).toHaveAttribute('data-project-id', runtime.projectId)
  await expect(videoPage).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('video-workspace-name')).toHaveText('IC-008 视频验收空间')
  await expect(page.getByTestId('video-project-name')).toHaveText('IC-008 合成视频项目')
  await expect(page.getByTestId('video-loading')).toHaveCount(0)
  await expect(page.getByTestId('video-model-panel')).toBeVisible()
}

export async function expectFullModelCapabilities(page: Page, generateRequests: string[]): Promise<void> {
  const modelInfo = page.getByTestId('video-model-info')
  await expect(modelInfo).toContainText('video-ic')
  await expect(modelInfo).toContainText('参考角色：参考素材 / 首帧 / 尾帧 / 参考视频 / 参考音频')
  await expect(modelInfo).toContainText('参考上限：4')
  await expect(modelInfo).toContainText('数量上限：2')
  await expect(modelInfo).toContainText('比例：16:9 / 9:16')
  await expect(modelInfo).toContainText('声音参数：支持')
  for (const testId of [
    'video-param-prompt',
    'video-param-negativePrompt',
    'video-param-duration',
    'video-param-generateAudio',
    'video-aspect-ratio',
    'video-count',
  ]) {
    await expect(page.getByTestId(testId)).toBeVisible()
  }
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('请填写参数 prompt')
  expect(generateRequests).toEqual([])
}

export async function fillCapabilityForm(page: Page, prompt: string): Promise<void> {
  await fillPrompt(page, prompt)
  await page.getByTestId('video-param-negativePrompt').fill('合成禁用词')
  await page.getByTestId('video-param-duration').selectOption('6')
  await page.getByTestId('video-aspect-ratio').selectOption('9:16')
  await page.getByTestId('video-param-generateAudio').check()
  await addReference(page, 0, 'first_frame', IC008_ASSETS.grid.assetId)
}

export async function expectFirstFrameRejections(page: Page, generateRequests: string[]): Promise<void> {
  await page.getByTestId('video-reference-asset').nth(0).selectOption(IC008_ASSETS.cuts.assetId)
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('首帧需要图片素材')
  expect(generateRequests).toEqual([])
  await page.getByTestId('video-reference-asset').nth(0).selectOption(IC008_ASSETS.grid.assetId)
  await addReference(page, 1, 'first_frame', IC008_ASSETS.tail.assetId)
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('首帧只能选择一个参考素材')
  expect(generateRequests).toEqual([])
}

export async function expectLimitedModelRejection(page: Page, generateRequests: string[]): Promise<void> {
  await selectModel(page, IC008_MODELS.limited)
  await expect(page.getByTestId('video-model-info')).toContainText('参考上限：1')
  await expect(page.getByTestId('video-model-info')).toContainText('数量上限：1')
  await expect(page.getByTestId('video-model-info')).toContainText('比例：16:9')
  await fillPrompt(page, '合成受限模型镜头')
  await addReference(page, 0, 'first_frame', IC008_ASSETS.cuts.assetId)
  const limitedRole = page.getByTestId('video-reference-role').nth(0)
  await expect(limitedRole.locator('option')).toHaveCount(1)
  await expect(limitedRole).toHaveValue('first_frame')
  await expect(page.getByTestId('video-reference-add')).toBeDisabled()
  await page.getByTestId('video-count').fill('2')
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('首帧需要图片素材')
  await expect(page.getByTestId('video-form-errors')).toContainText('生成数量需在 1 到 1 之间')
  expect(generateRequests).toEqual([])
}
