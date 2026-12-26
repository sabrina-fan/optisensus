import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import {
  blockLocal,
  dropFirstGenerateResponse,
  loginImageUser,
  openImageWorkbench,
  fillImageForm,
  submitImageForm,
  expectTaskStatus,
  recordGenerationTraffic,
  parseBody,
  toggleReference,
} from './support/ic-007-image-flow.mts'
import {
  setupImageCreationRuntime,
  IC007_PROFILES,
  IC007_REFS,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

let runtime: ImageCreationRuntime
test.beforeAll(async () => {
  runtime = await setupImageCreationRuntime()
})
test.afterAll(async () => {
  await runtime?.close()
})
const shot = (name: string) => resolve(root, '.cache/qa48', name + '.png')

// 模拟器生成的图片只有元数据，用固定合成图替代对象读取。
async function picture(page: Page) {
  const url = runtime.services.webBase + '/synthetic.png'
  await page.route('**/read-grants', async (route) => {
    const versionId = new URL(route.request().url()).pathname.split('/').at(-2)
    await route.fulfill({
      json: { status: 'ok', grant: { versionId, method: 'GET', purpose: 'transfer', url } },
    })
  })
  await page.route(url, (route) =>
    route.fulfill({
      path: resolve(root, 'apps/web/public/ic-003/fixtures/mask-sample.png'),
      contentType: 'image/png',
    }),
  )
}
async function draw(page: Page) {
  const editor = page.getByTestId('mask-editor')
  const layer = editor.locator('canvas')
  await expect(layer).toBeVisible()
  await editor.getByLabel('修改要求').fill('  换色  ')
  await expect(editor.getByRole('button', { name: '确认重绘' })).toBeDisabled()
  await layer.click()
  await expect(editor.getByRole('button', { name: '确认重绘' })).toBeEnabled()
  await editor.getByRole('button', { name: '清空标记' }).click()
  await expect(editor.getByRole('button', { name: '确认重绘' })).toBeDisabled()
  await layer.click()
  await editor.screenshot({ path: shot('marked') })
  return editor.getByRole('button', { name: '确认重绘' })
}
test('成图局部重绘仅使用已确认的标记版本', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  await picture(page)
  await fillImageForm(page, { prompt: '合成插画', profileKey: IC007_PROFILES.standard, aspectRatio: '4:3' })
  await toggleReference(page, IC007_REFS.b.assetId)
  await toggleReference(page, IC007_REFS.a.assetId)
  await submitImageForm(page)
  const parent = await expectTaskStatus(page, 'succeeded')
  verifyReferenceOrder()
  const traffic = recordGenerationTraffic(page)
  const edit = page.getByRole('button', { name: '局部重绘' })
  await expect(edit).toBeVisible()
  await edit.click()
  const confirm = await draw(page)
  expect(traffic.submits).toHaveLength(0)
  const upload = page.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('partNumber='), {
    timeout: 10000,
  })
  await confirm.click()
  const bytes = (await upload).postDataBuffer()
  assert.ok(bytes)
  await checkBluePixels(page, bytes)
  await expect(page.getByTestId('image-task-detail')).not.toHaveAttribute('data-task-id', parent)
  await expectTaskStatus(page, 'succeeded')
  expect(traffic.submits).toHaveLength(1)
  const body = parseBody(traffic.submits[0]!.body)
  verifyPlatform(body)
  const { prompt } = body.parameters as { prompt: string }
  assert.equal(
    createHash('sha256').update(prompt).digest('hex'),
    '3f11ce936527076d265e78d94f921e4e358e27111a6933a6d2f3e11dfa021344',
  )
  expect(body).toMatchObject({ count: 1, profileKey: IC007_PROFILES.standard, aspectRatio: '4:3' })
  expect(body.references).toHaveLength(1)
  expect(body.references).toEqual([
    {
      role: 'reference',
      assetId: expect.not.stringMatching(/^ast_ic_ref_a$/u),
      versionId: expect.any(String),
    },
  ])
  expect(blocked).toEqual([])
})

function verifyReferenceOrder() {
  const original = runtime.services.modelSimulator.requests.findLast(
    (r) => r.path.endsWith('/invocations') && r.method === 'POST',
  )
  expect(original?.body).toMatchObject({
    parameters: { prompt: '合成插画' },
    input: {
      generation: {
        references: [
          { sample: { assetVersionId: IC007_REFS.b.versionId } },
          { sample: { assetVersionId: IC007_REFS.a.versionId } },
        ],
      },
    },
  })
}

async function canvasPage(page: Page) {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  const url =
    runtime.services.apiBase + '/v1/workbench/workspaces/' + runtime.workspaceId + '/workbenches/ic/canvases'
  const { assetId, versionId } = IC007_REFS.a
  const source = {
    id: 'original',
    type: 'image',
    title: '合成画稿',
    position: { x: 0, y: 0 },
    width: 240,
    height: 180,
    ports: [{ id: 'out', direction: 'output', mediaType: 'image' }],
    metadata: { assetReference: { assetId, versionId }, size: '4:3' },
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: runtime.owner.cookie },
    body: JSON.stringify({
      name: '合成编辑画布',
      document: {
        viewport: { x: 0, y: 0, k: 1 },
        backgroundMode: 'dots',
        showImageInfo: true,
        nodes: [source],
        edges: [],
        media: [],
        chatSessions: [],
        activeChatId: null,
        agentConfig: null,
        autoTitlePending: false,
        sidePanel: { open: false, width: 280 },
        agentPanel: { open: false, width: 390 },
      },
    }),
  })
  const data = await response.text()
  assert.equal(response.status, 201, data)
  const {
    canvas: { id },
  } = JSON.parse(data) as { canvas: { id: string } }
  await page.goto(runtime.services.webBase + '/ic-001/canvas', { waitUntil: 'networkidle' })
  await page.locator('[data-testid="canvas-item"][data-canvas-id="' + id + '"]').click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id)
  await expect(page.getByTestId('canvas-node-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('合成编辑画布')
  const panel = page.getByTestId('canvas-image-edit')
  await expect(panel).toBeVisible()
  await panel.getByLabel('图片节点').selectOption('original')
  await panel.getByLabel('图片项目').selectOption(runtime.projectId)
  await panel.getByLabel('编辑模型').selectOption(IC007_PROFILES.standard)
  return { panel, blocked, id }
}

test('画布改视角只传原图版本并回写相连成图', async ({ page }) => {
  const { panel, blocked, id } = await canvasPage(page)
  const traffic = recordGenerationTraffic(page)
  await panel.getByRole('button', { name: '改视角' }).click()
  await picture(page)
  await panel.getByRole('button', { name: '预览视角' }).click({ timeout: 4000 })
  await expect(panel.getByLabel('原图视角预览')).toBeVisible()
  await panel.getByLabel('左右角度').fill('-25')
  await panel.getByLabel('广角').check()
  await panel.screenshot({ path: shot('angle') })
  expect(traffic.submits).toHaveLength(0)
  await panel.getByRole('button', { name: '确认改视角' }).click()
  await expect(page.getByTestId('canvas-node-count')).toHaveText('2', { timeout: 10000 })
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('1')
  await expect(panel).toContainText('已回写')
  expect(traffic.submits).toHaveLength(1)
  const body = parseBody(traffic.submits[0]!.body)
  verifyPlatform(body)
  expect(body.parameters).toEqual({
    prompt:
      '基于参考图重新生成同一主体的新视角，保持主体、颜色、材质和画面风格一致，不要只做透视变形。AI 多角度：向左旋转 25 度，俯视 9 度，镜头距离 4.8，广角镜头。',
  })
  expect(body.references).toEqual([
    { role: 'reference', assetId: IC007_REFS.a.assetId, versionId: IC007_REFS.a.versionId },
  ])
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('[data-testid="canvas-item"][data-canvas-id="' + id + '"]').click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id)
  await expect(panel).toContainText('已回写')
  await panel.getByRole('button', { name: '查看成图' }).click()
  await expect(panel.getByLabel('已归档成图')).toBeVisible()
  await panel.screenshot({ path: shot('result') })
  expect(blocked).toEqual([])
})

test('画布重绘拦截跨项目，丢回执后重开按同一标记版本恢复', async ({ page }) => {
  const { panel, blocked, id } = await canvasPage(page)
  await picture(page)
  const traffic = recordGenerationTraffic(page)
  await panel.getByLabel('图片项目').selectOption(runtime.otherProjectId)
  await panel.getByRole('button', { name: '局部重绘' }).click()
  await expect(panel.getByRole('alert')).toContainText('不属于当前项目')
  await panel.getByLabel('图片项目').selectOption(runtime.projectId)
  await panel.getByRole('button', { name: '局部重绘' }).click()
  const confirm = await draw(page)
  expect(traffic.submits).toHaveLength(0)
  const dropped = await dropFirstGenerateResponse(page)
  await confirm.click()
  const recover = panel.getByRole('button', { name: '按原幂等键恢复' })
  await expect(recover).toBeVisible({ timeout: 10000 })
  expect(dropped.dropped()).toBe(true)
  const before = runtime.services.modelSimulator.operations.length
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('[data-testid="canvas-item"][data-canvas-id="' + id + '"]').click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id)
  await recover.click()
  await expect(panel).toContainText('已回写', { timeout: 10000 })
  expect(runtime.services.modelSimulator.operations).toHaveLength(before)
  expect(traffic.submits).toHaveLength(2)
  const body = parseBody(traffic.submits[0]!.body)
  verifyPlatform(body)
  expect(parseBody(traffic.submits[1]!.body)).toEqual(body)
  const { prompt } = body.parameters as { prompt: string }
  expect(createHash('sha256').update(prompt).digest('hex')).toBe(
    '3f11ce936527076d265e78d94f921e4e358e27111a6933a6d2f3e11dfa021344',
  )
  expect(body.references).toHaveLength(1)
  expect(body.references).not.toContainEqual({
    role: 'reference',
    assetId: IC007_REFS.a.assetId,
    versionId: IC007_REFS.a.versionId,
  })
  await expect(page.getByTestId('canvas-node-count')).toHaveText('2')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('1')
  expect(blocked).toEqual([])
})

function verifyPlatform(body: Record<string, unknown>) {
  const sent = runtime.services.modelSimulator.requests.findLast(
    (r) => r.path.endsWith('/invocations') && r.method === 'POST',
  )
  const [{ versionId }] = body.references as [{ versionId: string }]
  expect(sent?.body).toMatchObject({
    purpose: 'media.generate',
    parameters: body.parameters,
    profileKey: body.profileKey,
    input: {
      generation: {
        kind: 'image',
        count: 1,
        aspectRatio: '4:3',
        references: [{ role: 'reference', sample: { assetVersionId: versionId, mediaType: 'image/png' } }],
      },
    },
  })
}

test('异步改视角刷新后仅查询原单', async ({ page }) => {
  const { panel, id } = await canvasPage(page)
  await panel.getByLabel('编辑模型').selectOption(IC007_PROFILES.async)
  const traffic = recordGenerationTraffic(page)
  await panel.getByRole('button', { name: '改视角' }).click()
  await panel.getByRole('button', { name: '确认改视角' }).click()
  const collect = panel.getByRole('button', { name: '查询原单并回写' })
  await expect(collect).toBeVisible({ timeout: 10000 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('[data-testid="canvas-item"][data-canvas-id="' + id + '"]').click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id)
  await collect.click()
  await expect(panel).toContainText('已回写', { timeout: 10000 })
  expect(traffic.collects).toHaveLength(1)
  expect(traffic.submits).toHaveLength(1)
  expect(parseBody(traffic.submits[0]!.body).parameters).toEqual({
    prompt:
      '基于参考图重新生成同一主体的新视角，保持主体、颜色、材质和画面风格一致，不要只做透视变形。AI 多角度：正面视角，俯视 9 度，镜头距离 4.8，标准镜头。',
  })
})

test('预算拒绝后重试先复核项目素材版本，显式重试才换键', async ({ page }) => {
  const { panel } = await canvasPage(page)
  const traffic = recordGenerationTraffic(page)
  const before = runtime.services.modelSimulator.operations.length
  await page.route(
    '**/models/generate',
    (route) => route.fulfill({ status: 403, json: { code: 'BUDGET_EXCEEDED', message: '预算不足' } }),
    { times: 1 },
  )
  await panel.getByRole('button', { name: '改视角' }).click()
  await panel.getByRole('button', { name: '确认改视角' }).click()
  await expect(panel).toContainText('预算不足')
  expect(runtime.services.modelSimulator.operations).toHaveLength(before)
  const retry = panel.getByRole('button', { name: /确认重新生成/u })
  await page.route('**/projects/*/assets', (route) => route.fulfill({ json: { status: 'ok', assets: [] } }), {
    times: 1,
  })
  await retry.click()
  await expect(panel.getByRole('alert')).toContainText('版本')
  expect(traffic.submits).toHaveLength(1)
  await retry.click()
  await expect(panel).toContainText('已回写')
  expect(traffic.submits).toHaveLength(2)
  const first = parseBody(traffic.submits[0]!.body)
  const second = parseBody(traffic.submits[1]!.body)
  expect(second.idempotencyKey).not.toBe(first.idempotencyKey)
  expect(second).toEqual({ ...first, idempotencyKey: second.idempotencyKey })
  expect(runtime.services.modelSimulator.operations).toHaveLength(before + 1)
})

async function checkBluePixels(page: Page, bytes: Buffer) {
  const result = await page.evaluate(async (base64) => {
    const original = await createImageBitmap(await (await fetch('/synthetic.png')).blob())
    const edited = await createImageBitmap(
      new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }),
    )
    function pixel(bitmap: ImageBitmap, x: number, y: number) {
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      return Array.from(ctx.getImageData(x, y, 1, 1).data)
    }
    return {
      size: [edited.width, edited.height],
      inside: pixel(edited, 85, 45),
      outside: pixel(edited, 5, 5),
      base: pixel(original, 85, 45),
      corner: pixel(original, 5, 5),
    }
  }, bytes.toString('base64'))
  expect(result.size).toEqual([200, 120])
  expect(result.outside).toEqual(result.corner)
  for (const [i, color] of [37, 99, 235].entries()) {
    expect(Math.abs(result.inside[i]! - (result.base[i]! * 0.62 + color * 0.38))).toBeLessThan(2)
  }
}

test('图片重绘回执丢失，重开后保留结果历史、模型和标记版本', async ({ page }) => {
  await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  await picture(page)
  await fillImageForm(page, { prompt: '合成样例', profileKey: IC007_PROFILES.standard, aspectRatio: '4:3' })
  await submitImageForm(page)
  await expectTaskStatus(page, 'succeeded')
  await page.getByRole('button', { name: '局部重绘' }).click()
  const confirm = await draw(page)
  const drop = await dropFirstGenerateResponse(page)
  const traffic = recordGenerationTraffic(page)
  await confirm.click()
  await expect(page.getByTestId('image-task-error')).toHaveAttribute('data-code', 'IMAGE_NETWORK_ERROR')
  expect(drop.dropped()).toBe(true)
  const count = runtime.services.modelSimulator.operations.length
  await page.reload({ waitUntil: 'networkidle' })
  await expectTaskStatus(page, 'uncertain')
  await page.getByTestId('image-task-recover').click()
  await expectTaskStatus(page, 'succeeded')
  await expect(page.getByTestId('image-task-item')).toHaveCount(2)
  expect(runtime.services.modelSimulator.operations).toHaveLength(count)
  expect(traffic.submits).toHaveLength(2)
  expect(traffic.submits[1]?.body).toBe(traffic.submits[0]?.body)
})

for (const mode of ['局部重绘', '改视角']) {
  test('画布' + mode + '将确认的型号与版本传至接单接口', async ({ page }) => {
    const { panel, blocked } = await canvasPage(page)
    await picture(page)
    const traffic = recordGenerationTraffic(page)
    await panel.getByRole('button', { name: mode }).click()
    const confirm = mode === '局部重绘' ? await draw(page) : panel.getByRole('button', { name: '确认改视角' })
    await confirm.click()
    await expect(panel).toContainText('已回写', { timeout: 10000 })
    expect(traffic.submits).toHaveLength(1)
    const expectedModel = { modelId: 'vendor-l-ic-image-v1', configVersion: 1 }
    const body = parseBody(traffic.submits[0]!.body)
    expect(body.expectedModel).toEqual(expectedModel)
    const submission = runtime.services.modelSimulator.requests.findLast(
      (r) => r.path.endsWith('/invocations') && r.method === 'POST',
    )
    expect(submission?.body).toMatchObject({ expectedModel, idempotencyKey: body.idempotencyKey })
    expect(blocked).toEqual([])
  })
}
