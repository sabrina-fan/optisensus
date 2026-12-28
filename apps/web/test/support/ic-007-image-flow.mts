import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import { IC007_EMAIL, IC007_REFS, type ImageCreationRuntime } from './ic-007-image-runtime.mts'

export const SYNTHETIC_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

export type ImageFormInput = {
  readonly prompt: string
  readonly profileKey: string
  readonly aspectRatio?: string
  readonly countInput?: string
}

export type ArchivedArtifactView = {
  readonly assetId: string
  readonly assetName: string
  readonly versionId: string
  readonly mediaType: string
  readonly digest: string
  readonly byteSize: string
}

export type GenerationTraffic = {
  readonly submits: { url: string; body: string }[]
  readonly collects: string[]
}

export async function loginImageUser(
  page: Page,
  runtime: ImageCreationRuntime,
  email: string = IC007_EMAIL,
): Promise<void> {
  await page.goto(`${runtime.services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, permissionPasswords.changed)
  if (email === runtime.viewer.email) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function waitImageWorkbenchReady(
  page: Page,
  runtime: ImageCreationRuntime,
  canWrite = true,
): Promise<void> {
  const workbench = page.getByTestId('image-creation-workbench')
  await expect(workbench).toBeVisible({ timeout: 15_000 })
  await expect(workbench).toHaveAttribute('data-workspace-id', runtime.workspaceId)
  await expect(workbench).toHaveAttribute('data-project-id', runtime.projectId)
  await expect(page.getByTestId('image-project-select')).toHaveValue(runtime.projectId)
  const profile = page.getByTestId('image-profile-select')
  await expect(profile).not.toHaveValue('')
  if (canWrite) await expect(profile).toBeEnabled()
  else await expect(profile).toBeDisabled()
  await expect(page.getByTestId('image-asset-option').first()).toBeVisible()
}

export async function openImageWorkbench(
  page: Page,
  runtime: ImageCreationRuntime,
  canWrite = true,
): Promise<void> {
  await page.goto(`${runtime.services.webBase}/ic-007/image`, { waitUntil: 'networkidle' })
  await waitImageWorkbenchReady(page, runtime, canWrite)
}

export async function fillImageForm(page: Page, input: ImageFormInput): Promise<void> {
  await page.getByTestId('image-prompt-input').fill(input.prompt)
  await page.getByTestId('image-profile-select').selectOption(input.profileKey)
  await page.getByTestId('image-aspect-ratio-select').selectOption(input.aspectRatio ?? '16:9')
  await page.getByTestId('image-count-input').fill(input.countInput ?? '1')
}

function assetOption(page: Page, assetId: string): Locator {
  return page.locator(`[data-testid="image-asset-option"][data-asset-id="${assetId}"]`)
}

export async function toggleReference(page: Page, assetId: string): Promise<void> {
  const option = assetOption(page, assetId)
  await expect(option).toBeVisible()
  await option.click()
  await expect(option).toHaveAttribute('data-selected', 'true')
  const chip = page.locator(`[data-testid="image-reference-item"][data-asset-id="${assetId}"]`)
  await expect(chip).toBeVisible()
}

export async function submitImageForm(page: Page): Promise<void> {
  const button = page.getByTestId('image-generate-button')
  await expect(button).toBeEnabled()
  await button.click()
}

export async function expectActionState(page: Page, state: string, code?: string): Promise<void> {
  const status = page.getByTestId('image-creation-status')
  await expect(status).toHaveAttribute('data-state', state, { timeout: 30_000 })
  if (code !== undefined) await expect(status).toHaveAttribute('data-code', code)
}

export async function expectTaskStatus(page: Page, status: string): Promise<string> {
  const detail = page.getByTestId('image-task-detail')
  await expect(detail).toBeVisible({ timeout: 30_000 })
  await expect(detail).toHaveAttribute('data-status', status)
  await expect(page.getByTestId('image-task-status')).toHaveAttribute('data-status', status)
  const taskId = await detail.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  return taskId ?? ''
}

async function readArchivedArtifacts(page: Page): Promise<ArchivedArtifactView[]> {
  const cards = page.getByTestId('image-archived-artifact')
  const count = await cards.count()
  const result: ArchivedArtifactView[] = []
  for (let index = 0; index < count; index += 1) {
    const card = cards.nth(index)
    const view = {
      assetId: (await card.getAttribute('data-asset-id')) ?? '',
      assetName: (await card.getAttribute('data-asset-name')) ?? '',
      versionId: (await card.getAttribute('data-version-id')) ?? '',
      mediaType: (await card.getAttribute('data-media-type')) ?? '',
      digest: (await card.getAttribute('data-digest')) ?? '',
      byteSize: (await card.getAttribute('data-byte-size')) ?? '',
    }
    expect(view.assetId).toMatch(/^ast_/u)
    expect(view.assetName).toBe(`生成图片 ${index + 1}`)
    expect(view.versionId).toMatch(/^(?:pv|av)_/u)
    expect(view.mediaType).toMatch(/^image\//u)
    expect(view.digest).toMatch(/^[0-9a-f]{64}$/u)
    expect(Number(view.byteSize)).toBeGreaterThan(0)
    result.push(view)
  }
  return result
}

export async function expectSucceededTask(
  page: Page,
  expected: {
    prompt: string
    profileKey: string
    aspectRatio: string
    count: number
    referenceAssetIds: readonly string[]
  },
  expectAction = true,
): Promise<ArchivedArtifactView[]> {
  if (expectAction) await expectActionState(page, 'success')
  await expectTaskStatus(page, 'succeeded')
  await expect(page.getByTestId('image-task-prompt')).toHaveText(expected.prompt)
  await expect(page.getByTestId('image-task-profile')).toHaveText(expected.profileKey)
  await expect(page.getByTestId('image-task-ratio')).toHaveText(expected.aspectRatio)
  await expect(page.getByTestId('image-task-count')).toHaveText(`${expected.count} 张`)
  const snapshotRefs = page.getByTestId('image-task-reference')
  await expect(snapshotRefs).toHaveCount(expected.referenceAssetIds.length)
  for (const [index, assetId] of expected.referenceAssetIds.entries()) {
    await expect(snapshotRefs.nth(index)).toHaveAttribute('data-asset-id', assetId)
  }
  const resultCount = page.getByTestId('image-result-count')
  await expect(resultCount).toHaveAttribute('data-expected', String(expected.count))
  await expect(resultCount).toHaveAttribute('data-actual', String(expected.count))
  const artifacts = await readArchivedArtifacts(page)
  expect(artifacts).toHaveLength(expected.count)
  const usage = page.getByTestId('image-task-usage')
  await expect(usage).toHaveAttribute('data-state', 'ready')
  await expect(usage).toHaveAttribute('data-input-tokens', '50')
  await expect(usage).toHaveAttribute('data-output-tokens', '20')
  await expect(usage).toHaveAttribute('data-total-tokens', '70')
  await expect(usage).toHaveAttribute('data-fee-micros', '80')
  await expect(page.getByTestId('image-task-fee')).toContainText('80 micros')
  return artifacts
}

export function recordGenerationTraffic(page: Page): GenerationTraffic {
  const traffic: GenerationTraffic = { submits: [], collects: [] }
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && path.endsWith('/models/generate')) {
      traffic.submits.push({ url: request.url(), body: request.postData() ?? '' })
    }
    if (request.method() === 'GET' && path.includes('/models/generate/')) {
      traffic.collects.push(request.url())
    }
  })
  return traffic
}

export async function injectStoredDraft(
  page: Page,
  runtime: ImageCreationRuntime,
  draft: Record<string, unknown>,
): Promise<void> {
  const key = await page.evaluate(
    (id) =>
      Object.keys(localStorage).find(
        (key) => key.startsWith('optisensus:image-creation:v2:') && key.endsWith(':' + id),
      ),
    runtime.projectId,
  )
  assert.ok(key)
  await page.evaluate(
    ({ storageKey, state }) => window.localStorage.setItem(storageKey, JSON.stringify(state)),
    { storageKey: key, state: { version: 1, draft, tasks: [] } },
  )
  await page.reload({ waitUntil: 'networkidle' })
  await waitImageWorkbenchReady(page, runtime)
}

export function foreignReferenceDraft(prompt: string): Record<string, unknown> {
  return {
    prompt,
    profileKey: 'ic-image',
    aspectRatio: '16:9',
    countInput: '1',
    references: [
      {
        assetId: IC007_REFS.foreign.assetId,
        versionId: IC007_REFS.foreign.versionId,
        name: '外部项目合成参考',
        contentType: 'image/png',
      },
    ],
  }
}

export async function blockLocal(page: Page, current: ImageCreationRuntime): Promise<string[]> {
  const blocked: string[] = []
  await blockExternal(page, current.services.webBase, blocked, [
    current.services.platformUrl,
    current.services.assets.url,
  ])
  return blocked
}

export function parseBody(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>
}

export function expectNoNewModelRequests(
  current: ImageCreationRuntime,
  requestsBefore: number,
  operationsBefore: number,
): void {
  assert.equal(current.services.modelSimulator.requests.length, requestsBefore)
  assert.equal(current.services.modelSimulator.operations.length, operationsBefore)
}

export async function submitAsyncTask(
  page: Page,
  input: { prompt: string; profileKey: string; countInput: string; referenceId?: string },
): Promise<string> {
  await fillImageForm(page, {
    prompt: input.prompt,
    profileKey: input.profileKey,
    aspectRatio: '9:16',
    countInput: input.countInput,
  })
  if (input.referenceId !== undefined) await toggleReference(page, input.referenceId)
  await submitImageForm(page)
  await expectActionState(page, 'pending', 'IMAGE_PENDING')
  await expectTaskStatus(page, 'pending')
  await expect(page.getByTestId('image-task-pending')).toBeVisible()
  await expect(page.getByTestId('image-task-collect')).toBeEnabled()
  await expect(page.getByTestId('image-task-result')).toHaveCount(0)
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(0)
  return (await page.getByTestId('image-task-detail').getAttribute('data-invocation-id')) ?? ''
}

export async function dropFirstGenerateResponse(page: Page): Promise<{ dropped: () => boolean }> {
  let dropped = false
  await page.route(new URL('/api/workbench/**/models/generate', page.url()).href, async (route) => {
    if (route.request().method() !== 'POST' || dropped) {
      await route.fallback()
      return
    }
    dropped = true
    const response = await route.fetch({ maxRedirects: 0 })
    expect(response.status()).toBe(202)
    await route.abort('failed')
  })
  return { dropped: () => dropped }
}
