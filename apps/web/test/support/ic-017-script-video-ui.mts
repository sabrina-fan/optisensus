import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { IC017_EVIDENCE_DIR, type ScriptVideoRuntime } from './ic-017-script-video-runtime.mts'

export type RowEdit = {
  readonly itemKey: string
  readonly ratio: '9:16' | '16:9'
  readonly seconds: number
  readonly title?: string
}

export type PreviewCounts = { readonly nodes: number; readonly edges: number }

export async function captureScriptVideoScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(IC017_EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: resolve(IC017_EVIDENCE_DIR, name), fullPage: true })
}

export function scriptVideoPageUrl(runtime: ScriptVideoRuntime, workbench = 'ic'): string {
  return (
    `${runtime.services.webBase}/workbench/${workbench}/projects/${runtime.projectId}` +
    `/script-video?workspaceId=${encodeURIComponent(runtime.workspaceId)}`
  )
}

export async function openScriptVideoPage(
  page: Page,
  runtime: ScriptVideoRuntime,
  canWrite = true,
): Promise<void> {
  await page.goto(scriptVideoPageUrl(runtime), { waitUntil: 'networkidle' })
  const workspace = page.getByTestId('script-video-workspace')
  await expect(workspace).toBeVisible({ timeout: 15_000 })
  await expect(workspace).toHaveAttribute('data-can-write', String(canWrite))
  await expect(page.getByTestId('script-video-loading')).toHaveCount(0)
}

export async function waitActionDone(page: Page, label: string): Promise<void> {
  const status = page.getByTestId('script-video-action-status')
  await expect(status).toHaveAttribute('data-state', 'succeeded', { timeout: 60_000 })
  await expect(status).toHaveAttribute('data-label', label)
}

export async function waitActionFailed(page: Page, label: string, code?: string): Promise<void> {
  const status = page.getByTestId('script-video-action-status')
  await expect(status).toHaveAttribute('data-state', 'failed', { timeout: 60_000 })
  await expect(status).toHaveAttribute('data-label', label)
  if (code !== undefined) await expect(status).toHaveAttribute('data-code', code)
}

export async function expectGraphCounts(page: Page, testId: string, counts: PreviewCounts): Promise<void> {
  const graph = page.getByTestId(testId)
  await expect(graph).toHaveAttribute('data-node-count', String(counts.nodes))
  await expect(graph).toHaveAttribute('data-edge-count', String(counts.edges))
  await expect(page.getByTestId(`${testId}-node`)).toHaveCount(counts.nodes)
  await expect(page.getByTestId(`${testId}-edge`)).toHaveCount(counts.edges)
  await expect(page.getByTestId(`${testId}-summary`)).toHaveText(
    `${counts.nodes} 节点 · ${counts.edges} 连线`,
  )
}

export async function expectExampleReadOnly(page: Page): Promise<void> {
  const item = page.getByTestId('script-video-example-item')
  await expect(item).toHaveCount(1)
  await expect(item).toContainText('4 条文案 · 12 节点 · 8 连线')
  const detail = page.getByTestId('script-video-example-detail')
  await expect(detail).toHaveAttribute('data-example-id', 'pet-four-scripts')
  await expect(detail).toHaveAttribute('data-readonly', 'true')
  await expect(page.getByTestId('script-video-example-readonly-badge')).toContainText('只读示例')
  const scripts = page.getByTestId('script-video-example-scripts')
  await expect(scripts).toHaveAttribute('readonly', '')
  await expect(scripts).toHaveValue(/场景：晨间喂食/u)
  assert.equal(await scripts.isEditable(), false)
  await expectGraphCounts(page, 'script-video-example-graph', { nodes: 12, edges: 8 })
}

export async function createCopyFromExample(page: Page, name: string): Promise<string> {
  await page.getByTestId('script-video-example-copy-name').fill(name)
  await page.getByTestId('script-video-example-copy-button').click()
  await waitActionDone(page, 'create-copy')
  const detail = page.getByTestId('script-video-copy-detail')
  await expect(detail).toBeVisible({ timeout: 15_000 })
  const copyId = await detail.getAttribute('data-copy-id')
  assert.ok(copyId)
  await expect(page.getByTestId('script-video-notice')).toContainText('示例保持只读不变')
  return copyId
}

export async function expectCopyDetail(page: Page, copyId: string, version: number): Promise<void> {
  const detail = page.getByTestId('script-video-copy-detail')
  await expect(detail).toHaveAttribute('data-copy-id', copyId)
  await expect(detail).toHaveAttribute('data-version', String(version))
  await expect(page.getByTestId('script-video-version')).toHaveText(`v${version}`)
  await expect(page.getByTestId('script-video-version')).toHaveAttribute('data-version', String(version))
}

export async function expectVersionHistory(page: Page, version: number): Promise<void> {
  const items = page.getByTestId('script-video-version-item')
  await expect(items).toHaveCount(version)
  const current = page.locator('[data-testid="script-video-version-item"][data-current="true"]')
  await expect(current).toHaveCount(1)
  await expect(current).toHaveAttribute('data-version', String(version))
}

export async function previewDraft(page: Page): Promise<void> {
  await page.getByTestId('script-video-preview-button').click()
  await waitActionDone(page, 'preview')
  await expect(page.getByTestId('script-video-preview-source')).toHaveText('未保存草稿预览')
}

export async function editCopyFields(
  page: Page,
  input: { name?: string; scriptsText?: string },
): Promise<void> {
  if (input.name !== undefined) await page.getByTestId('script-video-name-input').fill(input.name)
  if (input.scriptsText !== undefined) {
    await page.getByTestId('script-video-scripts-text').fill(input.scriptsText)
    await expect(page.getByTestId('script-video-row-settings-empty')).toBeVisible()
  }
}

export async function setRowSetting(page: Page, row: RowEdit): Promise<void> {
  const card = page.locator(`[data-testid="script-video-row-setting"][data-item-key="${row.itemKey}"]`)
  await expect(card).toBeVisible()
  if (row.title !== undefined) await card.getByTestId('script-video-row-title').fill(row.title)
  await card.getByTestId('script-video-row-ratio').selectOption(row.ratio)
  await card.getByTestId('script-video-row-seconds').fill(String(row.seconds))
}

export async function saveDraft(page: Page, expectedVersion: number): Promise<void> {
  await page.getByTestId('script-video-save-button').click()
  await waitActionDone(page, 'save')
  await expect(page.getByTestId('script-video-copy-detail')).toHaveAttribute(
    'data-version',
    String(expectedVersion),
  )
  await expect(page.getByTestId('script-video-notice')).toContainText(`v${expectedVersion}`)
}

export async function selectCopy(page: Page, copyId: string): Promise<void> {
  const item = page.locator(`[data-testid="script-video-copy-item"][data-copy-id="${copyId}"]`)
  await expect(item).toBeVisible({ timeout: 15_000 })
  await item.click()
  await expect(page.getByTestId('script-video-copy-detail')).toHaveAttribute('data-copy-id', copyId)
}

export async function expectNoError(page: Page): Promise<void> {
  await expect(page.getByTestId('script-video-error')).toHaveCount(0)
  await expect(page.getByTestId('script-video-load-error')).toHaveCount(0)
}
