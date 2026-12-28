import { expect, test } from '@playwright/test'
import {
  blockLocal,
  dropFirstGenerateResponse,
  expectSucceededTask,
  expectTaskStatus,
  fillImageForm,
  loginImageUser,
  openImageWorkbench,
  recordGenerationTraffic,
  submitImageForm,
  toggleReference,
} from './support/ic-007-image-flow.mts'
import {
  IC007_PROFILES,
  IC007_REFS,
  projectAssetCount,
  setupImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'
import { assertArchivedAssets } from './support/ic-007-image-assertions.mts'

let runtime: Awaited<ReturnType<typeof setupImageCreationRuntime>>

test.beforeAll(async () => {
  runtime = await setupImageCreationRuntime()
})
test.afterAll(async () => {
  await runtime?.close()
})

test('IC-007 同浏览器换账号不展示他人草稿和丢回执任务，原账号重登双图只归档一次', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const drop = await dropFirstGenerateResponse(page)
  const traffic = recordGenerationTraffic(page)
  const before = await projectAssetCount(runtime)
  const operations = runtime.services.modelSimulator.operations
  const initial = operations.length
  const prompt = '海岸双图 · 仅本人可见的未确认任务'
  const profileKey = IC007_PROFILES.standard
  await fillImageForm(page, { prompt, profileKey, countInput: '2' })
  await toggleReference(page, IC007_REFS.a.assetId)
  await submitImageForm(page)
  const id = await expectTaskStatus(page, 'uncertain')
  expect(drop.dropped()).toBe(true)
  expect(await projectAssetCount(runtime)).toBe(before + 2)
  await page.context().clearCookies()
  await loginImageUser(page, runtime, runtime.viewer.email)
  await openImageWorkbench(page, runtime, false)
  await expect(page.getByTestId('image-prompt-input')).toHaveValue('')
  await expect(page.getByTestId('image-task-item')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('viewer.png'), fullPage: true })
  await page.context().clearCookies()
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  expect(await expectTaskStatus(page, 'uncertain')).toBe(id)
  expect(traffic.submits).toHaveLength(1)
  await page.getByTestId('image-task-recover').click()
  const artifacts = await expectSucceededTask(page, {
    prompt,
    profileKey,
    count: 2,
    aspectRatio: '16:9',
    referenceAssetIds: [IC007_REFS.a.assetId],
  })
  expect(await expectTaskStatus(page, 'succeeded')).toBe(id)
  expect(traffic.submits).toHaveLength(2)
  expect(traffic.submits[1]?.body).toBe(traffic.submits[0]?.body)
  expect(operations).toHaveLength(initial + 1)
  expect(await projectAssetCount(runtime)).toBe(before + 2)
  await assertArchivedAssets(runtime, artifacts)
  expect(blocked).toEqual([])
  await page.screenshot({ path: test.info().outputPath('recovered.png'), fullPage: true })
})
