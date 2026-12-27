import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { asRecord } from '../lib/identity-client.ts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { root } from './support/identity-fixtures.mts'
import {
  blockLocal,
  loginImageUser,
  openImageWorkbench,
  fillImageForm,
  submitImageForm,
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
const pair = 'qa-image-pair'
const single = 'qa67-image-one'
test.beforeAll(async () => {
  runtime = await setupImageCreationRuntime()
  for (const profileKey of [single, pair, 'qa-ic-race', 'qa-ic-replay'])
    seedLProfile(runtime.services.modelSimulator, runtime.namespace, {
      profileKey,
      modelId: 'vendor-l-ic-image-v1',
      purpose: 'media.generate',
      capabilities: ['generation.image'],
      parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
      generation: {
        kinds: ['image'],
        resolutions: [],
        aspectRatios: ['4:3'],
        maxCount: profileKey === pair ? 2 : 1,
        referenceRoles: ['reference'],
        maxReferences: 8,
        workflows: [],
      },
    })
})
test.afterAll(async () => {
  await runtime?.close()
})
async function ready(page: Page, profileKey = single) {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await openImageWorkbench(page, runtime)
  await fillImageForm(page, { prompt: '  合成海岸\n留白  ', profileKey, aspectRatio: '4:3', countInput: '3' })
  await toggleReference(page, IC007_REFS.b.assetId)
  await toggleReference(page, IC007_REFS.a.assetId)
  const traffic = recordGenerationTraffic(page)
  return { blocked, traffic }
}
test('单图档案先告知三笔用量，确认后逐张独立生成', async ({ page }) => {
  const { blocked, traffic } = await ready(page)
  const before = runtime.services.modelSimulator.operations.length
  const button = page.getByTestId('image-generate-button')
  await button.click()
  await expect(page.getByTestId('image-creation-status')).not.toHaveAttribute('data-state', 'working')
  expect(traffic.submits).toHaveLength(0)
  const plan = page.getByTestId('image-split-plan')
  await expect(plan).toContainText('3 张')
  await expect(plan).toContainText('3 次请求')
  await expect(plan).toContainText('逐笔计费')
  await plan.screenshot({ path: resolve(root, '.cache/qa67/confirm.png') })
  await plan.getByRole('button', { name: '确认分张生成' }).click()
  await expect(page.locator('[data-testid="image-task-item"][data-status="succeeded"]')).toHaveCount(3, {
    timeout: 15000,
  })
  expect(traffic.submits).toHaveLength(3)
  const bodies = traffic.submits.map((r) => parseBody(r.body))
  assert.equal(new Set(bodies.map((b) => b.idempotencyKey)).size, 3)
  for (const body of bodies) {
    expect(body).toMatchObject({
      count: 1,
      profileKey: single,
      aspectRatio: '4:3',
      parameters: { prompt: '合成海岸\n留白' },
    })
    expect(body.references).toEqual(
      [IC007_REFS.b, IC007_REFS.a].map(({ assetId, versionId }) => ({
        role: 'reference',
        assetId,
        versionId,
      })),
    )
  }
  expect(runtime.services.modelSimulator.operations).toHaveLength(before + 3)
  await page.getByTestId('image-task-list').screenshot({ path: resolve(root, '.cache/qa67/tasks.png') })
  expect(blocked).toEqual([])
})

async function confirmBatch(page: Page) {
  await submitImageForm(page)
  await page.getByRole('button', { name: '确认分张生成' }).click({ timeout: 5000 })
}

test('第二笔预算拒绝即停止，重开后仅重试这一张并明示额外计费', async ({ page }) => {
  const { traffic, blocked } = await ready(page)
  let calls = 0
  await page.route('**/models/generate', (route) =>
    ++calls === 2
      ? route.fulfill({ status: 403, json: { code: 'BUDGET_EXCEEDED', message: '预算不足' } })
      : route.fallback(),
  )
  await confirmBatch(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('剩余 1 张未提交')
  expect(traffic.submits).toHaveLength(2)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('image-task-failed')).toContainText('仅重试第 2 张')
  await expect(page.getByTestId('image-task-failed')).toContainText('重新计费')
  await page.getByTestId('image-task-retry').click()
  await expect(page.locator('[data-testid="image-task-item"][data-status="succeeded"]')).toHaveCount(2)
  expect(traffic.submits).toHaveLength(3)
  const bodies = traffic.submits.map((r) => parseBody(r.body))
  expect(bodies[2]).toEqual({ ...bodies[1], idempotencyKey: bodies[2]?.idempotencyKey })
  expect(new Set(bodies.map((b) => b.idempotencyKey)).size).toBe(3)
  expect(blocked).toEqual([])
})

test('第二笔回执丢失重开只恢复原键，不自动发送第三笔', async ({ page }) => {
  const { traffic, blocked } = await ready(page)
  let calls = 0
  await page.route('**/models/generate', async (route) => {
    if (++calls !== 2) return route.fallback()
    const response = await route.fetch({ maxRedirects: 0 })
    expect(response.status()).toBe(202)
    return route.abort('failed')
  })
  await confirmBatch(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('剩余 1 张未提交')
  const accepted = runtime.services.modelSimulator.operations.length
  await page.reload({ waitUntil: 'networkidle' })
  expect(traffic.submits).toHaveLength(2)
  await page.getByTestId('image-task-recover').click()
  await expect(page.locator('[data-testid="image-task-item"][data-status="succeeded"]')).toHaveCount(2)
  expect(traffic.submits).toHaveLength(3)
  expect(traffic.submits[2]?.body).toBe(traffic.submits[1]?.body)
  expect(runtime.services.modelSimulator.operations).toHaveLength(accepted)
  expect(blocked).toEqual([])
})

test('多张档案仍单请求，旧异步三张任务刷新后按原数量查单', async ({ page }) => {
  const { traffic, blocked } = await ready(page, IC007_PROFILES.async)
  await submitImageForm(page)
  await expect(page.getByTestId('image-task-pending')).toBeVisible()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('image-task-collect').click()
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(3)
  expect(traffic.submits).toHaveLength(1)
  expect(parseBody(traffic.submits[0]!.body).count).toBe(3)
  expect(traffic.collects).toHaveLength(1)
  expect(traffic.collects[0]).toContain('kind=image&count=3')
  expect(blocked).toEqual([])
})

test('取消、修改草稿和授权版本失效均不派发', async ({ page }) => {
  const { traffic } = await ready(page)
  await submitImageForm(page)
  const plan = page.getByTestId('image-split-plan')
  await plan.getByRole('button', { name: '取消' }).click()
  await submitImageForm(page)
  await page.getByTestId('image-count-input').fill('2')
  await expect(plan).toHaveCount(0)
  await page.route('**/projects/*/assets', (route) => route.fulfill({ json: { status: 'ok', assets: [] } }), {
    times: 1,
  })
  await confirmBatch(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('参考图版本')
  expect(traffic.submits).toHaveLength(0)
})

test('本地无法保存恢复键时不开始分单', async ({ page }) => {
  const { traffic } = await ready(page)
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await confirmBatch(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('无法保存')
  expect(traffic.submits).toHaveLength(0)
})

test('首张完成后模型换版，不用新版本继续派发', async ({ page }) => {
  const { traffic, blocked } = await ready(page)
  await page.route('**/capabilities?purpose=media.generate', async (route) => {
    if (!traffic.submits.length) return route.fallback()
    const response = await route.fetch({ maxRedirects: 0 })
    const json = asRecord(await response.json())
    assert.ok(json && Array.isArray(json.profiles))
    const profile = json.profiles.map(asRecord).find((item) => item?.profileKey === single)
    assert.ok(profile && typeof profile.configVersion === 'number')
    profile.configVersion++
    return route.fulfill({ response, json })
  })
  await confirmBatch(page)
  const status = page.getByTestId('image-creation-status')
  await expect(status).toContainText('模型版本')
  await expect(status).toContainText('剩余 2 张未提交')
  await expect(page.locator('[data-testid="image-task-item"][data-status="succeeded"]')).toHaveCount(1)
  expect(traffic.submits).toHaveLength(1)
  expect(blocked).toEqual([])
})

const expectedModel = { modelId: 'vendor-l-ic-image-v1', configVersion: 1 }
async function usage() {
  const path = '/v1/workbench/workspaces/' + runtime.workspaceId + '/workbenches/ic/usage/summary'
  const response = await fetch(runtime.services.apiBase + path, {
    headers: { Cookie: runtime.owner.cookie },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  assert.equal(response.status, 200)
  const body = asRecord(await response.json())
  const totals = asRecord(body?.totals)
  assert.ok(totals && typeof totals.settledAmount === 'number' && body?.counts)
  return { totals, counts: body.counts }
}

test('分单已确认，接单前同型号换版返回 409，不产生供应商操作且停止后续', async ({ page }) => {
  const key = 'qa-ic-race'
  const { traffic, blocked } = await ready(page, key)
  const sim = runtime.services.modelSimulator
  const before = sim.operations.length
  const budget = await usage()
  await page.route(
    '**/models/generate',
    async (route) => {
      sim.publish(runtime.namespace, key, { modelId: expectedModel.modelId })
      return route.fulfill({ response: await route.fetch({ maxRedirects: 0 }) })
    },
    { times: 1 },
  )
  const reply = page.waitForResponse('**/models/generate')
  await confirmBatch(page)
  expect((await reply).status()).toBe(409)
  await expect(page.getByTestId('image-creation-status')).toContainText('剩余 2 张未提交')
  expect(traffic.submits).toHaveLength(1)
  expect(parseBody(traffic.submits[0]!.body).expectedModel).toEqual(expectedModel)
  expect(sim.operations).toHaveLength(before)
  expect((await usage()).totals.settledAmount).toBe(budget.totals.settledAmount)
  expect(blocked).toEqual([])
})

test('已受理丢回执后换版，刷新恢复原版本且不重发供应商请求', async ({ page }) => {
  const key = 'qa-ic-replay'
  const { traffic, blocked } = await ready(page, key)
  const sim = runtime.services.modelSimulator
  await page.route(
    '**/models/generate',
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      expect(response.status()).toBe(202)
      sim.publish(runtime.namespace, key, { modelId: expectedModel.modelId })
      return route.abort('failed')
    },
    { times: 1 },
  )
  await confirmBatch(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('剩余 2 张未提交')
  const accepted = sim.operations.length
  const paid = await usage()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('image-task-recover').click()
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(1)
  expect(traffic.submits).toHaveLength(2)
  expect(parseBody(traffic.submits[0]!.body).expectedModel).toEqual(expectedModel)
  expect(traffic.submits[1]?.body).toBe(traffic.submits[0]?.body)
  expect(sim.operations).toHaveLength(accepted)
  expect(await usage()).toEqual(paid)
  expect(blocked).toEqual([])
})

test('IC-007 双图上限内单笔，超限需确认后按单张逐笔提交', async ({ page }) => {
  const { traffic, blocked } = await ready(page, pair)
  const count = page.getByTestId('image-count-input')
  const summary = page.getByTestId('image-order-summary')
  await count.fill('2')
  await expect(summary).toContainText('共 2 张 · 单笔上限 2 张 · 1 笔')
  await count.fill('3')
  await expect(summary).toContainText('共 3 张 · 单笔上限 2 张 · 3 笔')
  await submitImageForm(page)
  const plan = page.getByTestId('image-split-plan')
  await expect(plan).toContainText('3 次请求')
  expect(traffic.submits).toHaveLength(0)
  await plan.screenshot({ path: test.info().outputPath('pair.png') })
  await plan.getByRole('button', { name: '确认分张生成' }).click()
  await expect(page.locator('[data-testid="image-task-item"][data-status="succeeded"]')).toHaveCount(3, {
    timeout: 15000,
  })
  const bodies = traffic.submits.map((r) => parseBody(r.body))
  expect(bodies.map((b) => b.count)).toEqual([1, 1, 1])
  expect(new Set(bodies.map((b) => b.idempotencyKey)).size).toBe(3)
  for (const body of bodies) expect(body.expectedModel).toEqual(expectedModel)
  expect(blocked).toEqual([])
})

test('IC-007 双图上限提交两张只生成一单', async ({ page }) => {
  const { traffic, blocked } = await ready(page, pair)
  await page.getByTestId('image-count-input').fill('2')
  await submitImageForm(page)
  await expect(page.locator('[data-testid="image-task-item"][data-status="succeeded"]')).toHaveCount(1)
  expect(traffic.submits.map((r) => parseBody(r.body).count)).toEqual([2])
  expect(blocked).toEqual([])
})

test('IC-007 丢回执后可只查原单，旧服务不回退为提交', async ({ page }) => {
  const { traffic, blocked } = await ready(page, pair)
  const path = new URL('/**/models/generate', page.url()).href
  const lookups: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/generate/recover')) lookups.push(r.postData()!)
  })
  await page.route(
    path,
    async (route) => {
      const original = await route.fetch({ maxRedirects: 0 })
      expect(original.status()).toBe(202)
      await route.abort()
    },
    { times: 1 },
  )
  await confirmBatch(page)
  await expect(page.getByTestId('image-task-uncertain')).toBeVisible()
  await expect(page.getByTestId('image-creation-status')).toContainText('剩余 2 张未提交')
  const accepted = runtime.services.modelSimulator.operations.length
  const paid = await usage()
  await page.reload()
  const lookup = page.getByRole('button', { name: '只查原单' })
  await expect(lookup).toBeVisible()
  await expect(page.getByTestId('image-task-recover')).toContainText('首次计费')
  await page.route(path + '/recover', (route) => route.fulfill({ status: 404, json: {} }), { times: 1 })
  await lookup.click()
  await expect(page.getByTestId('image-creation-status')).toContainText('未提交')
  await expect(lookup).toBeEnabled()
  expect(traffic.submits).toHaveLength(1)
  await lookup.click()
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(1)
  expect(lookups).toEqual([traffic.submits[0]?.body, traffic.submits[0]?.body])
  expect(traffic.submits).toHaveLength(1)
  expect(runtime.services.modelSimulator.operations).toHaveLength(accepted)
  expect(await usage()).toEqual(paid)
  expect(blocked).toEqual([])
})

test('IC-007 首包未送达，查无和重定向均不生成，仅主动确认才首次计费', async ({ page }) => {
  const { traffic, blocked } = await ready(page, pair)
  const path = new URL('/**/models/generate', page.url()).href
  const sim = runtime.services.modelSimulator
  const before = sim.operations.length
  const paid = await usage()
  await page.route(path, (route) => route.abort(), { times: 1 })
  await confirmBatch(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('剩余 2 张未提交')
  const lookup = page.getByRole('button', { name: '只查原单' })
  await page.getByTestId('image-task-uncertain').screenshot({ path: resolve(root, '.cache/wire-lookup.png') })
  await page.route(
    path + '/recover',
    (route) => route.fulfill({ status: 307, headers: { location: traffic.submits[0]!.url } }),
    { times: 1 },
  )
  for (let attempt = 0; attempt < 2; attempt++) {
    await lookup.click()
    await expect(page.getByTestId('image-creation-status')).toContainText('未提交')
    await expect(lookup).toBeEnabled()
    expect(traffic.submits).toHaveLength(1)
    expect(sim.operations).toHaveLength(before)
    expect(await usage()).toEqual(paid)
  }
  await page.getByRole('button', { name: '确认按原键重发（可能首次计费）' }).click()
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(1)
  expect(traffic.submits).toHaveLength(2)
  expect(traffic.submits[1]?.body).toBe(traffic.submits[0]?.body)
  expect(sim.operations).toHaveLength(before + 1)
  expect(blocked).toEqual([])
})
