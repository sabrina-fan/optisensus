import assert from 'node:assert/strict'
import { expect, test, type Page, type Route } from '@playwright/test'
import {
  blockLocal,
  expectNoNewModelRequests,
  expectSucceededTask,
  fillImageForm,
  loginImageUser,
  openImageWorkbench,
  recordGenerationTraffic,
  waitImageWorkbenchReady,
} from './support/ic-007-image-flow.mts'
import {
  IC007_PROFILES,
  captureImageScreenshot,
  setupImageCreationRuntime,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

const PROJECTS_PATTERN = '**/api/workbench/workspaces/*/workbenches/ic/projects'
const CAPABILITIES_PATTERN = '**/api/workbench/workspaces/*/workbenches/ic/models/capabilities*'
const ASSETS_PATTERN = '**/api/workbench/workspaces/*/workbenches/ic/projects/*/assets'
const GENERATE_PATTERN = '**/api/workbench/workspaces/*/workbenches/ic/projects/*/models/generate'

let runtime: ImageCreationRuntime

test.beforeAll(async () => {
  runtime = await setupImageCreationRuntime()
})

test.afterAll(() => runtime?.close())

function deferred(): { gate: Promise<void>; release: () => void } {
  let release: (() => void) | undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  return { gate, release: () => release?.() }
}

async function captureResponsiveEmpty(page: Page): Promise<void> {
  const workbench = page.getByTestId('image-creation-workbench')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(page.getByTestId('image-task-empty')).toBeVisible()
      expect(await workbench.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      await captureImageScreenshot(page, `16-empty-${colorScheme}-${width}.png`)
    }
  }
}

async function holdInitialResources(page: Page, gate: Promise<void>) {
  const seen = { projects: 0, capabilities: 0, assets: 0 }
  const hold = (key: keyof typeof seen) => async (route: Route) => {
    seen[key] += 1
    await gate
    await route.continue()
  }
  await page.route(PROJECTS_PATTERN, hold('projects'))
  await page.route(CAPABILITIES_PATTERN, hold('capabilities'))
  await page.route(ASSETS_PATTERN, hold('assets'))
  return seen
}

function failWith(message: string): (route: Route) => Promise<void> {
  return (route) => route.fulfill({ status: 503, json: { code: 'IMAGE_SYNTHETIC_UNAVAILABLE', message } })
}

async function gateGenerate(page: Page, gate: Promise<void>): Promise<() => number> {
  let reads = 0
  await page.route(GENERATE_PATTERN, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    reads += 1
    await gate
    await route.continue()
  })
  return () => reads
}

async function doubleClickGenerate(page: Page): Promise<void> {
  await page.getByTestId('image-generate-button').evaluate((element) => {
    const button = element as HTMLButtonElement
    button.click()
    button.click()
  })
}

test('初始空态在 390、820、1440 明暗主题下保持可用且不新增模型请求', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  const traffic = recordGenerationTraffic(page)
  await openImageWorkbench(page, runtime)
  const requestsBefore = runtime.services.modelSimulator.requests.length
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await expect(page.getByTestId('image-task-empty')).toContainText('尚未生成图片')
  await expect(page.getByTestId('image-task-detail')).toHaveCount(0)
  await expect(page.getByTestId('image-task-item')).toHaveCount(0)
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(0)
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'idle')
  assert.equal(traffic.submits.length, 0)
  assert.equal(traffic.collects.length, 0)
  await captureResponsiveEmpty(page)
  expectNoNewModelRequests(runtime, requestsBefore, operationsBefore)
  expect(blocked).toEqual([])
})

test('项目、模型与素材加载期间显示加载态并禁用生成，释放后恢复', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  const pending = deferred()
  const seen = await holdInitialResources(page, pending.gate)
  await page.goto(`${runtime.services.webBase}/ic-007/image`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('image-projects-loading')).toContainText('正在加载工作空间项目')
  await expect(page.getByTestId('image-generate-button')).toBeDisabled()
  await expect.poll(() => seen.projects).toBe(1)
  await expect.poll(() => seen.capabilities).toBe(1)
  assert.equal(seen.assets, 0)
  await captureImageScreenshot(page, '17-loading.png')
  pending.release()
  await waitImageWorkbenchReady(page, runtime)
  await expect(page.getByTestId('image-projects-loading')).toHaveCount(0)
  await expect(page.getByTestId('image-generate-button')).toBeEnabled()
  assert.deepEqual(seen, { projects: 1, capabilities: 1, assets: 1 })
  expect(blocked).toEqual([])
})

test('项目与能力失败、仅素材失败时展示错误且不崩溃或新增模型请求', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await page.route(PROJECTS_PATTERN, failWith('合成项目列表暂时不可用'))
  await page.route(CAPABILITIES_PATTERN, failWith('合成模型能力暂时不可用'))
  await page.goto(`${runtime.services.webBase}/ic-007/image`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('image-projects-error')).toContainText('合成项目列表暂时不可用')
  await expect(page.getByTestId('image-capabilities-error')).toContainText('合成模型能力暂时不可用')
  await expect(page.getByTestId('image-generate-button')).toBeDisabled()
  await expect(page.getByTestId('image-task-empty')).toBeVisible()
  await captureImageScreenshot(page, '18-projects-capabilities-error.png')
  await page.unroute(PROJECTS_PATTERN)
  await page.unroute(CAPABILITIES_PATTERN)
  await page.route(ASSETS_PATTERN, failWith('合成素材列表暂时不可用'))
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('image-project-select')).toHaveValue(runtime.projectId)
  await expect(page.getByTestId('image-profile-select')).not.toHaveValue('')
  await expect(page.getByTestId('image-projects-error')).toHaveCount(0)
  await expect(page.getByTestId('image-capabilities-error')).toHaveCount(0)
  await expect(page.getByTestId('image-assets-error')).toContainText('合成素材列表暂时不可用')
  await expect(page.getByTestId('image-task-empty')).toBeVisible()
  await expect(page.getByTestId('image-generate-button')).toBeEnabled()
  await captureImageScreenshot(page, '19-assets-error.png')
  assert.equal(traffic.submits.length, 0)
  assert.equal(traffic.collects.length, 0)
  assert.equal(runtime.services.modelSimulator.operations.length, operationsBefore)
  expect(blocked).toEqual([])
})

test('生成按钮重复触发只派发一次，成功后刷新保持结果且不新增模型请求', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const operationsBefore = runtime.services.modelSimulator.operations.length
  const prompt = '合成 IC-007 防重复提交并刷新保留'
  await fillImageForm(page, {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '16:9',
    countInput: '1',
  })
  const pending = deferred()
  const reads = await gateGenerate(page, pending.gate)
  await doubleClickGenerate(page)
  await expect.poll(reads).toBe(1)
  const generate = page.getByTestId('image-generate-button')
  await expect(generate).toBeDisabled()
  await expect(generate).toContainText('生成中')
  await expect(page.getByTestId('image-creation-status')).toContainText('正在经统一模型网关生成图片')
  pending.release()
  const expected = {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '16:9',
    count: 1,
    referenceAssetIds: [],
  }
  await expectSucceededTask(page, expected)
  assert.equal(reads(), 1)
  assert.equal(traffic.submits.length, 1)
  assert.equal(runtime.services.modelSimulator.operations.length, operationsBefore + 1)
  const operationsAfter = runtime.services.modelSimulator.operations.length
  await page.reload({ waitUntil: 'networkidle' })
  await waitImageWorkbenchReady(page, runtime)
  await expect(page.getByTestId('image-prompt-input')).toHaveValue(prompt)
  await expect(page.getByTestId('image-task-item')).toHaveCount(1)
  await expectSucceededTask(page, expected, false)
  assert.equal(runtime.services.modelSimulator.operations.length, operationsAfter)
  assert.equal(traffic.submits.length, 1)
  assert.equal(traffic.collects.length, 0)
  await captureImageScreenshot(page, '20-duplicate-guard-reloaded.png')
  expect(blocked).toEqual([])
})
