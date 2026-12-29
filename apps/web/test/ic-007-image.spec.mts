import { inspectImageLayout } from './ic-007-image-layout.mts'
import { registerImageResumeTests } from './support/ic-007-image-resume.mts'
import assert from 'node:assert/strict'
import { expect, test } from '@playwright/test'
import {
  SYNTHETIC_PNG,
  blockLocal,
  dropFirstGenerateResponse,
  expectActionState,
  expectNoNewModelRequests,
  expectSucceededTask,
  expectTaskStatus,
  fillImageForm,
  foreignReferenceDraft,
  injectStoredDraft,
  loginImageUser,
  openImageWorkbench,
  parseBody,
  recordGenerationTraffic,
  submitAsyncTask,
  submitImageForm,
  toggleReference,
  waitImageWorkbenchReady,
} from './support/ic-007-image-flow.mts'
import {
  assertArchivedAssets,
  expectFailedTask,
  expectReadonlyWorkbench,
} from './support/ic-007-image-assertions.mts'
import {
  IC007_PROFILES,
  IC007_REFS,
  IC007_VIEWER_EMAIL,
  captureImageScreenshot,
  projectAssetCount,
  setupImageCreationRuntime,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

let runtime: ImageCreationRuntime

test.beforeAll(async () => {
  runtime = await setupImageCreationRuntime()
})

test.afterAll(() => runtime?.close())

test('合法生成保留提示词、参考图、比例与数量，核对实际张数、归档和用量并刷新保留', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const operationsBefore = runtime.services.modelSimulator.operations.length
  const prompt = '合成 IC-007 生成 16:9 双图'
  const expected = {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '16:9',
    count: 2,
    referenceAssetIds: [IC007_REFS.a.assetId, IC007_REFS.b.assetId],
  }
  await fillImageForm(page, {
    prompt,
    profileKey: expected.profileKey,
    aspectRatio: expected.aspectRatio,
    countInput: '2',
  })
  await toggleReference(page, IC007_REFS.a.assetId)
  await toggleReference(page, IC007_REFS.b.assetId)
  await submitImageForm(page)
  const artifacts = await expectSucceededTask(page, expected)
  assert.equal(await projectAssetCount(runtime), assetsBefore + 2)
  assert.equal(runtime.services.modelSimulator.operations.length, operationsBefore + 1)
  await assertArchivedAssets(runtime, artifacts)
  assert.equal(traffic.submits.length, 1)
  assert.equal(traffic.collects.length, 0)
  const body = parseBody(traffic.submits[0]!.body)
  assert.equal(body.purpose, 'media.generate')
  assert.equal(body.profileKey, IC007_PROFILES.standard)
  assert.equal(body.kind, 'image')
  assert.equal(body.aspectRatio, '16:9')
  assert.equal(body.count, 2)
  assert.deepEqual(body.parameters, { prompt })
  assert.deepEqual(body.references, [
    { role: 'reference', assetId: IC007_REFS.a.assetId, versionId: IC007_REFS.a.versionId },
    { role: 'reference', assetId: IC007_REFS.b.assetId, versionId: IC007_REFS.b.versionId },
  ])
  await captureImageScreenshot(page, '01-success.png')
  await page.reload({ waitUntil: 'networkidle' })
  await waitImageWorkbenchReady(page, runtime)
  await expect(page.getByTestId('image-prompt-input')).toHaveValue(prompt)
  await expect(page.getByTestId('image-profile-select')).toHaveValue(IC007_PROFILES.standard)
  await expect(page.getByTestId('image-aspect-ratio-select')).toHaveValue('16:9')
  await expect(page.getByTestId('image-count-input')).toHaveValue('2')
  await expect(page.getByTestId('image-reference-item')).toHaveCount(2)
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'idle')
  await expectSucceededTask(page, expected, false)
  await assertArchivedAssets(runtime, artifacts)
  await captureImageScreenshot(page, '02-success-after-reload.png')
  await inspectImageLayout(page)
  expect(blocked).toEqual([])
})

test('非法数量在派发前拦截，不请求模型网关也不新增素材', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const requestsBefore = runtime.services.modelSimulator.requests.length
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await fillImageForm(page, {
    prompt: '合成非法数量拦截',
    profileKey: IC007_PROFILES.standard,
    countInput: '0',
  })
  await submitImageForm(page)
  await expectActionState(page, 'blocked', 'IMAGE_INVALID_COUNT')
  for (const invalid of ['11', '1.5']) {
    await page.getByTestId('image-count-input').fill(invalid)
    await submitImageForm(page)
    await expectActionState(page, 'blocked', 'IMAGE_INVALID_COUNT')
    await expect(page.getByTestId('image-creation-status')).toContainText('1 到 10')
  }
  assert.equal(traffic.submits.length, 0)
  expectNoNewModelRequests(runtime, requestsBefore, operationsBefore)
  assert.equal(await projectAssetCount(runtime), assetsBefore)
  await expect(page.getByTestId('image-task-detail')).toHaveCount(0)
  await captureImageScreenshot(page, '03-preflight-invalid-count.png')
  expect(blocked).toEqual([])
})

test('篡改本地草稿引用外部项目素材：派发前按无权参考图拦截', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const prompt = '合成篡改外部参考图'
  await injectStoredDraft(page, runtime, foreignReferenceDraft(prompt))
  await expect(page.getByTestId('image-prompt-input')).toHaveValue(prompt)
  await expect(page.getByTestId('image-reference-item')).toHaveAttribute(
    'data-asset-id',
    IC007_REFS.foreign.assetId,
  )
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const requestsBefore = runtime.services.modelSimulator.requests.length
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await submitImageForm(page)
  await expectActionState(page, 'blocked', 'IMAGE_UNAUTHORIZED_REFERENCE')
  await expect(page.getByTestId('image-creation-status')).toContainText('不属于当前项目')
  assert.equal(traffic.submits.length, 0)
  expectNoNewModelRequests(runtime, requestsBefore, operationsBefore)
  assert.equal(await projectAssetCount(runtime), assetsBefore)
  await expect(page.getByTestId('image-task-detail')).toHaveCount(0)
  await captureImageScreenshot(page, '04-preflight-unauthorized-reference.png')
  expect(blocked).toEqual([])
})

test('未声明字符串 prompt 参数的模型在派发前显式拦截', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const requestsBefore = runtime.services.modelSimulator.requests.length
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await fillImageForm(page, {
    prompt: '合成缺少提示词参数模型',
    profileKey: IC007_PROFILES.noPrompt,
    countInput: '1',
  })
  await expect(page.getByTestId('image-profile-prompt-warning')).toBeVisible()
  await submitImageForm(page)
  await expectActionState(page, 'blocked', 'IMAGE_MODEL_PROMPT_UNSUPPORTED')
  assert.equal(traffic.submits.length, 0)
  expectNoNewModelRequests(runtime, requestsBefore, operationsBefore)
  await captureImageScreenshot(page, '05-preflight-missing-prompt-param.png')
  expect(blocked).toEqual([])
})

test('上传本地合成参考图后加入当前项目，随生成请求保留并归档', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const allAssets = page.getByTestId('image-asset-option')
  const optionsBefore = await allAssets.count()
  const assetsBefore = await projectAssetCount(runtime)
  await page.getByTestId('image-reference-file-input').setInputFiles({
    name: '合成参考图.png',
    mimeType: 'image/png',
    buffer: SYNTHETIC_PNG,
  })
  const upload = page.getByTestId('image-upload-status')
  await expect(upload).toHaveAttribute('data-state', 'success', { timeout: 30_000 })
  await expect(upload).toContainText('已上传并添加 1 张参考图')
  const chip = page.getByTestId('image-reference-item')
  await expect(chip).toHaveCount(1)
  const assetId = (await chip.getAttribute('data-asset-id')) ?? ''
  const versionId = (await chip.getAttribute('data-version-id')) ?? ''
  assert.match(assetId, /^ast_/u)
  assert.match(versionId, /^(?:pv|av)_/u)
  await expect(allAssets).toHaveCount(optionsBefore + 1)
  const uploadedOption = page.locator(`[data-testid="image-asset-option"][data-asset-id="${assetId}"]`)
  await expect(uploadedOption).toHaveAttribute('data-selected', 'true')
  assert.equal(await projectAssetCount(runtime), assetsBefore + 1)
  const traffic = recordGenerationTraffic(page)
  const prompt = '合成已上传参考图生成'
  await fillImageForm(page, {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '1:1',
    countInput: '1',
  })
  await submitImageForm(page)
  const artifacts = await expectSucceededTask(page, {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '1:1',
    count: 1,
    referenceAssetIds: [assetId],
  })
  const body = parseBody(traffic.submits[0]!.body)
  assert.deepEqual(body.references, [{ role: 'reference', assetId, versionId }])
  await assertArchivedAssets(runtime, artifacts)
  await captureImageScreenshot(page, '06-upload-reference-success.png')
  expect(blocked).toEqual([])
})

test('异步任务提交待查，查单按请求类型与数量核对归档并记录用量', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const prompt = '合成异步双图核对'
  const invocationId = await submitAsyncTask(page, {
    prompt,
    profileKey: IC007_PROFILES.async,
    countInput: '2',
    referenceId: IC007_REFS.a.assetId,
  })
  assert.match(invocationId, /^[0-9a-f-]{36}$/u)
  assert.equal(await projectAssetCount(runtime), assetsBefore)
  await captureImageScreenshot(page, '07-async-pending.png')
  await page.getByTestId('image-task-collect').click()
  const artifacts = await expectSucceededTask(page, {
    prompt,
    profileKey: IC007_PROFILES.async,
    aspectRatio: '9:16',
    count: 2,
    referenceAssetIds: [IC007_REFS.a.assetId],
  })
  assert.equal(traffic.collects.length, 1)
  assert.match(new URL(traffic.collects[0]!).search, /^\?kind=image&count=2$/u)
  assert.ok(new URL(traffic.collects[0]!).pathname.endsWith(`/models/generate/${invocationId}`))
  assert.equal(await projectAssetCount(runtime), assetsBefore + 2)
  await assertArchivedAssets(runtime, artifacts)
  await captureImageScreenshot(page, '08-async-collected-success.png')
  expect(blocked).toEqual([])
})

test('同步实际张数少于请求：返回失败、无归档且不新增项目素材', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await fillImageForm(page, {
    prompt: '合成请求 2 张实际 1 张',
    profileKey: IC007_PROFILES.short,
    aspectRatio: '16:9',
    countInput: '2',
  })
  await toggleReference(page, IC007_REFS.b.assetId)
  await submitImageForm(page)
  await expectFailedTask(page, 'WORKBENCH_UPSTREAM_UNAVAILABLE')
  await expect(page.getByTestId('image-task-retry')).toBeEnabled()
  assert.equal(traffic.submits.length, 1)
  assert.equal(await projectAssetCount(runtime), assetsBefore)
  assert.equal(runtime.services.modelSimulator.operations.length, operationsBefore + 1)
  await captureImageScreenshot(page, '09-count-mismatch-failed.png')
  expect(blocked).toEqual([])
})

test('异步实际张数不一致：查单阻断归档并保留失败任务可重试', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  await submitAsyncTask(page, {
    prompt: '合成异步实际张数不足',
    profileKey: IC007_PROFILES.asyncShort,
    countInput: '2',
  })
  await page.getByTestId('image-task-collect').click()
  await expectFailedTask(page, 'WORKBENCH_UPSTREAM_UNAVAILABLE')
  await expect(page.getByTestId('image-task-retry')).toBeEnabled()
  assert.equal(traffic.collects.length, 1)
  assert.match(new URL(traffic.collects[0]!).search, /^\?kind=image&count=2$/u)
  assert.equal(await projectAssetCount(runtime), assetsBefore)
  await captureImageScreenshot(page, '10-async-count-mismatch-blocked.png')
  expect(blocked).toEqual([])
})

test('响应丢失后保留原幂等键恢复，不重复派发且归档仅登记一次', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const drop = await dropFirstGenerateResponse(page)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const prompt = '合成响应丢失幂等恢复'
  await fillImageForm(page, {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '1:1',
    countInput: '1',
  })
  await toggleReference(page, IC007_REFS.a.assetId)
  await submitImageForm(page)
  await expectActionState(page, 'error', 'IMAGE_NETWORK_ERROR')
  const taskId = await expectTaskStatus(page, 'uncertain')
  expect(drop.dropped()).toBe(true)
  await expect(page.getByTestId('image-task-uncertain')).toBeVisible()
  await expect(page.getByTestId('image-task-recover')).toBeEnabled()
  assert.equal(await projectAssetCount(runtime), assetsBefore + 1)
  const operationsAfterFirst = runtime.services.modelSimulator.operations.length
  await captureImageScreenshot(page, '11-lost-response-uncertain.png')
  await page.getByTestId('image-task-recover').click()
  const artifacts = await expectSucceededTask(page, {
    prompt,
    profileKey: IC007_PROFILES.standard,
    aspectRatio: '1:1',
    count: 1,
    referenceAssetIds: [IC007_REFS.a.assetId],
  })
  assert.equal(await expectTaskStatus(page, 'succeeded'), taskId)
  await expect(page.getByTestId('image-task-detail')).toHaveAttribute('data-replayed', 'true')
  await expect(page.getByTestId('image-task-replayed')).toContainText('已重放，未重复派发')
  await expect(page.getByTestId('image-creation-status')).toContainText('未重复派发')
  assert.equal(traffic.submits.length, 2)
  assert.deepEqual(parseBody(traffic.submits[1]!.body), parseBody(traffic.submits[0]!.body))
  assert.equal(runtime.services.modelSimulator.operations.length, operationsAfterFirst)
  assert.equal(await projectAssetCount(runtime), assetsBefore + 1)
  await assertArchivedAssets(runtime, artifacts)
  await captureImageScreenshot(page, '12-lost-response-recovered.png')
  expect(blocked).toEqual([])
})

test('模型生成失败不归档，重试使用新幂等键并保留原快照成功', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  const traffic = recordGenerationTraffic(page)
  const assetsBefore = await projectAssetCount(runtime)
  const prompt = '合成失败重试保留快照'
  await fillImageForm(page, {
    prompt,
    profileKey: IC007_PROFILES.recover,
    aspectRatio: '16:9',
    countInput: '1',
  })
  await toggleReference(page, IC007_REFS.b.assetId)
  await submitImageForm(page)
  await expectFailedTask(page, 'MODEL_GENERATION_OUTPUT_INVALID')
  await expect(page.getByTestId('image-task-error')).toContainText('未归档任何产物')
  await expect(page.getByTestId('image-task-retry')).toBeEnabled()
  const failedTaskId = await expectTaskStatus(page, 'failed')
  assert.equal(await projectAssetCount(runtime), assetsBefore)
  await captureImageScreenshot(page, '13-model-failed-retry-ready.png')
  runtime.services.modelSimulator.publish(runtime.namespace, IC007_PROFILES.recover, {
    modelId: 'vendor-l-ic-image-v1',
  })
  await page.getByTestId('image-task-retry').click()
  const artifacts = await expectSucceededTask(page, {
    prompt,
    profileKey: IC007_PROFILES.recover,
    aspectRatio: '16:9',
    count: 1,
    referenceAssetIds: [IC007_REFS.b.assetId],
  })
  const succeededTaskId = await expectTaskStatus(page, 'succeeded')
  assert.notEqual(succeededTaskId, failedTaskId)
  assert.equal(traffic.submits.length, 2)
  const first = parseBody(traffic.submits[0]!.body)
  const second = parseBody(traffic.submits[1]!.body)
  assert.notEqual(first.idempotencyKey, second.idempotencyKey)
  const { idempotencyKey: firstKey, ...firstRest } = first
  const { idempotencyKey: secondKey, ...secondRest } = second
  assert.ok(firstKey)
  assert.ok(secondKey)
  assert.deepEqual(secondRest, firstRest)
  assert.equal(await projectAssetCount(runtime), assetsBefore + 1)
  await assertArchivedAssets(runtime, artifacts)
  await captureImageScreenshot(page, '14-model-retry-success.png')
  expect(blocked).toEqual([])
})

test('只读成员可查看项目与模型但所有写入和派发控件禁用', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime, IC007_VIEWER_EMAIL)
  await openImageWorkbench(page, runtime, false)
  const traffic = recordGenerationTraffic(page)
  await expectReadonlyWorkbench(page)
  await expect(page.getByTestId('image-task-empty')).toBeVisible()
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'idle')
  assert.equal(traffic.submits.length, 0)
  await captureImageScreenshot(page, '15-viewer-readonly.png')
  expect(blocked).toEqual([])
})

registerImageResumeTests(() => runtime)
