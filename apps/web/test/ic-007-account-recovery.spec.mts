import { readFile } from 'node:fs/promises'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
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
  parseBody,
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

const single = 'plain-one'
const expectedModel = { modelId: 'vendor-l-ic-image-v1', configVersion: 1 }
function seedSingle(profileKey: string, reference = true, withFee = true) {
  seedLProfile(runtime.services.modelSimulator, runtime.namespace, {
    profileKey,
    provider: 'volcengine-agent-plan',
    credentialAlias: 'synthetic-plan',
    usageShape: withFee ? 'full' : 'tokens-only',
    modelId: expectedModel.modelId,
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 2000 } },
    generation: {
      kinds: ['image'],
      maxCount: 1,
      resolutions: [],
      workflows: [],
      aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '2:1'],
      referenceRoles: reference ? ['reference'] : [],
      maxReferences: reference ? 8 : 0,
    },
  })
}

test('IC-007 图片工作流进入普通单图保留当前项目，不沿用其他项目', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  await page.getByTestId('image-project-select').selectOption(runtime.otherProjectId)
  const { services, workspaceId, projectId } = runtime
  const traffic = recordGenerationTraffic(page)
  await page.goto(
    services.webBase + '/workbench/ic/projects/' + projectId + '/image-workflows?workspaceId=' + workspaceId,
  )
  await expect(page.getByTestId('image-workflows-page')).toBeVisible()
  const link = page.getByRole('link', { name: 'AI 图片创作', exact: true })
  await expect(link).toBeVisible()
  await expect(page.getByTestId('image-workflow-loading')).toHaveCount(0)
  await expect(page.getByTestId('image-workflow-error')).toHaveCount(0)
  await page.getByTestId('image-workflows-page').screenshot({ path: test.info().outputPath('workflow.png') })
  await link.click()
  await expect(page.getByTestId('image-project-select')).toHaveValue(projectId)
  await page.reload()
  await expect(page.getByTestId('image-project-select')).toHaveValue(projectId)
  await page.getByTestId('image-project-select').selectOption(runtime.otherProjectId)
  await page.reload()
  await expect(page.getByTestId('image-project-select')).toHaveValue(runtime.otherProjectId)
  const url = new URL(page.url())
  url.searchParams.set('projectId', 'missing')
  await page.goto(url.href, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('image-project-select')).toHaveValue('')
  await expect(page.getByTestId('image-generate-button')).toBeDisabled()
  expect(traffic.submits).toHaveLength(0)
  expect(blocked).toEqual([])
})

test('IC-007 普通单图锁定版本，回片重开后用授权归档图编辑，连点不重投', async ({ page }) => {
  seedSingle(single)
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const before = await projectAssetCount(runtime)
  const prompt = '晴空下的海岸'
  await fillImageForm(page, { profileKey: single, prompt })
  await page.getByTestId('image-generate-button').evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  const snapshot = { profileKey: single, prompt, aspectRatio: '16:9', count: 1, referenceAssetIds: [] }
  const first = await expectSucceededTask(page, snapshot)
  expect(traffic.submits).toHaveLength(1)
  expect(parseBody(traffic.submits[0]!.body)).toMatchObject({ expectedModel, count: 1, references: [] })
  await page.reload()
  expect(await expectSucceededTask(page, snapshot, false)).toEqual(first)
  const { assetId, versionId } = first[0]!
  await toggleReference(page, assetId)
  const edit = '保持海岸轮廓，改成傍晚'
  await page.getByTestId('image-prompt-input').fill(edit)
  await submitImageForm(page)
  const edited = { ...snapshot, prompt: edit, referenceAssetIds: [assetId] }
  const second = await expectSucceededTask(page, edited)
  expect(parseBody(traffic.submits[1]!.body)).toMatchObject({
    expectedModel,
    count: 1,
    references: [{ role: 'reference', assetId, versionId }],
  })
  await page.reload()
  expect(await expectSucceededTask(page, edited, false)).toEqual(second)
  await assertArchivedAssets(runtime, [...first, ...second])
  expect(await projectAssetCount(runtime)).toBe(before + 2)
  expect(traffic.submits).toHaveLength(2)
  expect(blocked).toEqual([])
  // 生成模拟器只登记产物元数据，独立的存储替身需要同版本的合成图片。
  runtime.services.assets.seedUnregisteredVersion({
    versionId: second[0]!.versionId,
    ownerNamespace: runtime.namespace,
    bytes: await readFile(new URL('../public/ic-003/fixtures/mask-sample.png', import.meta.url)),
    contentType: 'image/png',
    fileName: 'synthetic.png',
  })
  await page.getByRole('button', { name: '查看成图' }).click()
  await expect(page.getByLabel('已归档成图')).toBeVisible()
  expect(traffic.submits).toHaveLength(2)
  expect(blocked).toEqual([])
  await page.getByTestId('image-task-detail').screenshot({ path: test.info().outputPath('edited.png') })
})

test('IC-007 普通单图丢回执费用待核，重开只查原单不补投', async ({ page }) => {
  const profileKey = 'single-lost'
  seedSingle(profileKey)
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const before = await projectAssetCount(runtime)
  const ops = runtime.services.modelSimulator.operations
  const initial = ops.length
  const drop = await dropFirstGenerateResponse(page)
  const prompt = '海岸白塔'
  await fillImageForm(page, { profileKey, prompt })
  await submitImageForm(page)
  const id = await expectTaskStatus(page, 'uncertain')
  expect(drop.dropped()).toBe(true)
  await page.reload()
  expect(await expectTaskStatus(page, 'uncertain')).toBe(id)
  await expect(page.getByTestId('image-task-usage')).toContainText('费用待核')
  const lookup = page.getByRole('button', { name: '只查原单' })
  await expect(lookup).toBeEnabled()
  await expect(page.getByTestId('image-task-recover')).toHaveCount(0)
  await page.getByTestId('image-task-detail').screenshot({ path: test.info().outputPath('lookup.png') })
  await page.route(
    '**/models/generate/recover',
    (route) => route.fulfill({ status: 404, json: { status: 'error' } }),
    { times: 1 },
  )
  await lookup.click()
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-code', 'IMAGE_LOOKUP_FAILED')
  expect(traffic.submits).toHaveLength(1)
  await lookup.click()
  await expectSucceededTask(page, {
    prompt,
    profileKey,
    count: 1,
    aspectRatio: '16:9',
    referenceAssetIds: [],
  })
  expect(await expectTaskStatus(page, 'succeeded')).toBe(id)
  expect(await projectAssetCount(runtime)).toBe(before + 1)
  expect(traffic.submits).toHaveLength(1)
  expect(ops).toHaveLength(initial + 1)
  expect(blocked).toEqual([])
})

test('IC-007 普通单图未声明引用时阻止编辑，不能降级成文生图', async ({ page }) => {
  const profileKey = 'single-text'
  seedSingle(profileKey, false)
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  await fillImageForm(page, { profileKey, prompt: '保留原图' })
  await toggleReference(page, IC007_REFS.a.assetId)
  await submitImageForm(page)
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'blocked')
  expect(traffic.submits).toHaveLength(0)
  expect(blocked).toEqual([])
})

test('IC-007 普通单图派发前复核撤权，不改用其他档案', async ({ page }) => {
  const profileKey = 'single-revoke'
  seedSingle(profileKey)
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  await fillImageForm(page, { profileKey, prompt: '窗台光影' })
  runtime.services.modelSimulator.setAuthorization(runtime.namespace, profileKey, 'revoked', null)
  await submitImageForm(page)
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'blocked')
  expect(traffic.submits).toHaveLength(0)
  expect(blocked).toEqual([])
})

test('IC-007 普通单图有成品但费用未回传，重开仍待核', async ({ page }) => {
  const profileKey = 'single-fee'
  seedSingle(profileKey, true, false)
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  await fillImageForm(page, { profileKey, prompt: '山间的灯火' })
  await submitImageForm(page)
  const id = await expectTaskStatus(page, 'succeeded')
  await expect(page.getByTestId('image-task-fee')).toContainText('待核')
  await page.reload()
  expect(await expectTaskStatus(page, 'succeeded')).toBe(id)
  await expect(page.getByTestId('image-task-fee')).toContainText('待核')
  await page.getByTestId('image-task-detail').screenshot({ path: test.info().outputPath('fee.png') })
  expect(traffic.submits).toHaveLength(1)
  expect(blocked).toEqual([])
})
