import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { IC014_EVIDENCE_DIR, type PopostRuntime } from './ic-014-popost-runtime.mts'

export async function capturePopostScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(IC014_EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: resolve(IC014_EVIDENCE_DIR, name), fullPage: true })
}

export function popostPageUrl(runtime: PopostRuntime, workbench = 'ic'): string {
  return (
    `${runtime.services.webBase}/workbench/${workbench}/projects/${runtime.projectId}` +
    `/popost?workspaceId=${encodeURIComponent(runtime.workspaceId)}`
  )
}

export async function openPopostPage(page: Page, runtime: PopostRuntime, canWrite = true): Promise<void> {
  await page.goto(popostPageUrl(runtime), { waitUntil: 'networkidle' })
  const workspace = page.getByTestId('popost-workspace')
  await expect(workspace).toBeVisible({ timeout: 15_000 })
  await expect(workspace).toHaveAttribute('data-can-write', String(canWrite))
  await expect(page.getByTestId('popost-page')).toHaveAttribute('data-can-write', String(canWrite))
  await expect(page.getByTestId('popost-loading')).toHaveCount(0)
  await expect(page.getByTestId('popost-load-error')).toHaveCount(0)
}

export async function waitPopostActionDone(page: Page, label: string, timeout = 90_000): Promise<void> {
  const status = page.getByTestId('popost-action-status')
  await expect(status).toHaveAttribute('data-state', 'succeeded', { timeout })
  await expect(status).toHaveAttribute('data-label', label)
}

export async function waitPopostActionFailed(
  page: Page,
  label: string,
  code?: string,
  timeout = 90_000,
): Promise<void> {
  const status = page.getByTestId('popost-action-status')
  await expect(status).toHaveAttribute('data-state', 'failed', { timeout })
  await expect(status).toHaveAttribute('data-label', label)
  if (code !== undefined) await expect(status).toHaveAttribute('data-code', code)
}

export async function fillPopostName(page: Page, name: string): Promise<void> {
  await page.getByTestId('popost-name-input').fill(name)
}

export async function setPopostSceneField(
  page: Page,
  index: number,
  field: 'heading' | 'body' | 'narration' | 'seconds' | 'visual' | 'audio',
  value: string,
): Promise<void> {
  await page.getByTestId(`popost-scene-${index}-${field}`).fill(value)
}

export async function createPopostThroughUi(page: Page, name: string): Promise<void> {
  await fillPopostName(page, name)
  await page.getByTestId('popost-create-button').click()
  await waitPopostActionDone(page, '创建工程')
  await expect(page.locator('[data-testid="popost-project-item"][data-active="true"]')).toBeVisible()
}

export async function savePopostVersion(page: Page, expectedVersion: number): Promise<void> {
  await page.getByTestId('popost-save-button').click()
  await waitPopostActionDone(page, '保存新版本')
  const current = page.locator('[data-testid="popost-version-item"][data-current="true"]')
  await expect(current).toHaveAttribute('data-version', String(expectedVersion))
}

export async function selectPopostEngine(page: Page, engine: 'self' | 'internal-popost'): Promise<void> {
  await page.getByTestId('popost-engine-select').selectOption(engine)
  const active = page.getByTestId('popost-engine-active-license')
  await expect(active).toHaveAttribute('data-engine', engine)
  await expect(active).toHaveAttribute('data-approved', 'true')
}

export async function generatePopostPreview(page: Page): Promise<void> {
  await page.getByTestId('popost-preview-button').click()
  await waitPopostActionDone(page, '生成预览')
  const image = page.getByTestId('popost-preview-image')
  await expect(image).toBeVisible({ timeout: 15_000 })
  const loaded = await image.evaluate(
    (element) => element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0,
  )
  assert.equal(loaded, true, '预览联系表应加载为可见图片')
}

export async function renderPopostThroughUi(page: Page): Promise<string> {
  await page.getByTestId('popost-render-button').click()
  await waitPopostActionDone(page, '整片渲染')
  const panel = page.getByTestId('popost-manifest-panel')
  const renderId = await panel.getAttribute('data-render-id')
  assert.ok(renderId, '渲染后应选中新渲染记录')
  return renderId
}

export async function selectPopostRender(page: Page, renderId: string): Promise<void> {
  await page.getByTestId(`popost-inspect-${renderId}`).click()
  await expect(page.getByTestId('popost-manifest-panel')).toHaveAttribute('data-render-id', renderId)
}

export async function requestPopostGrant(page: Page, renderId: string): Promise<string> {
  await page.getByTestId(`popost-grant-${renderId}`).click()
  await waitPopostActionDone(page, '申请下载授权')
  const panel = page.getByTestId('popost-grant-panel')
  await expect(panel).toHaveAttribute('data-render-id', renderId)
  const href = await page.getByTestId('popost-download-link').getAttribute('href')
  assert.ok(href, '下载授权应包含地址')
  return href
}

export async function fetchPopostGrant(url: string): Promise<Buffer> {
  assert.match(url, /^http:\/\/127\.0\.0\.1:/u)
  const response = await fetch(url)
  assert.equal(response.status, 200)
  return Buffer.from(await response.arrayBuffer())
}
