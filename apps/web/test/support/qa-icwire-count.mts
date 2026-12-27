import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { asRecord } from '../../lib/identity-client.ts'
import { root } from './identity-fixtures.mts'

export async function checkImageOrders(page: Page, panel: Locator, select: () => Promise<void>) {
  const count = panel.getByLabel('生成图片数量')
  await expect(count).toHaveValue('2')
  const sent: { idempotencyKey: string; count: number; expectedModel: unknown }[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/models/generate')) sent.push(r.postDataJSON())
  })
  await count.fill('16')
  await expect(panel.getByRole('alert')).toContainText('1 至 15')
  await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
  const submit = panel.getByRole('button', { name: '提交生成' })
  for (const total of [11, 15]) {
    const before = sent.length
    await count.fill(String(total))
    await expect(panel).toContainText('共 ' + total + ' 张 · 单笔上限 2 张 · ' + total + ' 笔')
    await submit.click()
    const confirm = panel.getByRole('button', { name: '确认分张生成' })
    await expect(confirm).toBeVisible()
    assert.equal(sent.length, before)
    await panel.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal(sent.length, before)
    await submit.click()
    await panel.screenshot({ path: resolve(root, '.cache/wire-confirm.png') })
    await confirm.click()
    await expect(panel.getByRole('status')).toHaveCount(total, { timeout: 60000 })
    assert.equal(sent.length, before + total)
    for (const part of sent.slice(before)) {
      assert.equal(part.count, 1)
      assert.deepEqual(part.expectedModel, { modelId: 'vendor-l-ic-image-v1', configVersion: 1 })
    }
    const success = await panel.getByRole('status').allTextContents()
    assert.ok(success.every((s) => s.includes('succeeded') && s.includes('av_')))
    await page.reload()
    await select()
    await count.fill(String(total))
    await panel.getByRole('button', { name: '查询原单' }).click()
    await expect(panel.getByRole('status')).toHaveText(success, { timeout: 30000 })
    assert.equal(sent.length, before + total)
  }
  assert.equal(new Set(sent.map((b) => b.idempotencyKey)).size, 26)
}

export async function checkRejectedPart(page: Page, panel: Locator, select: () => Promise<void>) {
  const sent: string[] = []
  await page.route(new URL('/**/models/generate', page.url()).href, (route) => {
    sent.push(route.request().postData()!)
    if (sent.length === 2)
      return route.fulfill({ status: 403, json: { code: 'BUDGET_EXCEEDED', message: '预算不足' } })
    return route.fallback()
  })
  const count = panel.getByLabel('生成图片数量')
  await count.fill('4')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await panel.getByRole('button', { name: '确认分张生成' }).click()
  await expect(panel.getByRole('alert')).toContainText('BUDGET_EXCEEDED')
  await expect(panel.getByRole('status')).toHaveCount(1)
  const first = await panel.getByRole('status').innerText()
  assert.equal(sent.length, 2)
  await page.reload()
  await select()
  await count.fill('4')
  const query = panel.getByRole('button', { name: '查询原单' })
  await query.click()
  await expect(query).toBeEnabled()
  await expect(panel.getByRole('status')).toHaveText(first)
  assert.equal(sent.length, 2)
  await page.unroute(new URL('/**/models/generate', page.url()).href)
  await checkLostReceipt(page, panel, select)
  await checkPendingBatch(page, panel, select)
}

export async function checkBatchGuards(
  page: Page,
  panel: Locator,
  runtime: import('./ic-007-image-runtime.mts').ImageCreationRuntime,
) {
  const { namespace, projectId, services } = runtime
  const sim = services.modelSimulator
  await panel.getByLabel('生成节点').selectOption('original')
  await panel.getByLabel('模型档案').selectOption('ic-image')
  await panel.getByLabel('归档项目').selectOption(projectId)
  await panel.getByLabel('提示词', { exact: true }).fill('合成画面')
  const count = panel.getByLabel('生成图片数量')
  await expect(count).toHaveValue('1')
  await count.fill('3')
  const submit = panel.getByRole('button', { name: '提交生成' })
  const confirm = panel.getByRole('button', { name: '确认分张生成' })
  await submit.click()
  await count.fill('5')
  await expect(confirm).toHaveCount(0)
  const before = sim.operations.length
  await submit.click()
  sim.setAuthorization(namespace, 'ic-image', 'active', '2020-01-01T00:00:00.000Z')
  await confirm.click()
  await expect(panel.getByRole('alert')).toContainText('授权')
  assert.equal(sim.operations.length, before)
  sim.setAuthorization(namespace, 'ic-image', 'active', null)
  await page.route(
    new URL('/**/models/generate', page.url()).href,
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      assert.equal(response.status(), 202)
      sim.setAuthorization(namespace, 'ic-image', 'revoked', null)
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await submit.click()
  await confirm.click()
  await expect(panel.getByRole('status')).toContainText('succeeded')
  await expect(panel.getByRole('alert')).toContainText('授权')
  assert.equal(sim.operations.length, before + 1)
  await panel.screenshot({ path: resolve(root, '.cache/wire-stopped.png') })
  sim.setAuthorization(namespace, 'ic-image', 'active', null)
  await count.fill('6')
  await submit.click()
  await page.route(
    new URL('/**/models/generate', page.url()).href,
    async (route) => {
      sim.publish(namespace, 'ic-image', { modelId: 'vendor-l-ic-image-v1' })
      await route.fulfill({ response: await route.fetch({ maxRedirects: 0 }) })
    },
    { times: 1 },
  )
  await confirm.click()
  await expect(panel.getByRole('alert')).toContainText('MODEL_CONFIG_CHANGED')
  assert.equal(sim.operations.length, before + 1)
}

async function checkLostReceipt(page: Page, panel: Locator, select: () => Promise<void>) {
  const path = new URL('/**/models/generate', page.url()).href
  const count = panel.getByLabel('生成图片数量')
  for (const accepted of [false, true]) {
    const total = accepted ? '7' : '8'
    let posts = 0
    let original = ''
    let id = ''
    const lookups: string[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/generate/recover')) lookups.push(r.postData()!)
    })
    await page.route(path, async (route) => {
      posts++
      original = route.request().postData()!
      if (accepted) {
        const response = await route.fetch({ maxRedirects: 0 })
        assert.equal(response.status(), 202)
        const receipt = asRecord(await response.json())
        const task = asRecord(receipt?.invocation)?.invocationId
        assert.ok(typeof task === 'string' && task.length > 0)
        id = task
      }
      await route.abort()
    })
    await count.fill(total)
    await panel.getByRole('button', { name: '提交生成' }).click()
    await panel.getByRole('button', { name: '确认分张生成' }).click()
    await expect(panel.getByRole('alert')).toBeVisible()
    await page.reload()
    await select()
    await count.fill(total)
    await page.route(path + '/recover', (route) => route.fulfill({ status: 404, json: {} }), { times: 1 })
    await panel.getByRole('button', { name: '查询原单' }).click()
    await expect(panel.getByRole('alert')).toContainText('未取得任务号')
    assert.equal(posts, 1)
    assert.deepEqual(lookups, [original])
    const query = panel.getByRole('button', { name: '查询原单' })
    await query.click()
    await expect(query).toBeEnabled()
    assert.deepEqual(lookups, [original, original])
    if (accepted) {
      const status = panel.getByRole('status')
      await expect(status).toContainText(id)
      await expect(status).toContainText('av_')
      await panel.screenshot({ path: resolve(root, '.cache/wire-recovered.png') })
      await query.click()
      await expect(query).toBeEnabled()
      assert.equal(lookups.length, 2)
    } else {
      await expect(panel.getByRole('alert')).toContainText('未取得任务号')
      await expect(panel.getByRole('status')).toHaveCount(0)
    }
    assert.equal(posts, 1)
    await page.unroute(path)
  }
}

async function checkPendingBatch(page: Page, panel: Locator, select: () => Promise<void>) {
  const count = panel.getByLabel('生成图片数量')
  const profile = panel.getByLabel('模型档案')
  const posted: string[] = []
  const collected: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/models/generate'))
      posted.push(request.postData()!)
    if (request.method() === 'GET' && request.url().includes('/models/generate/'))
      collected.push(request.url())
  })
  await profile.selectOption('ic-image-async')
  await count.fill('10')
  await expect(panel).toContainText('共 10 张 · 单笔上限 10 张 · 1 笔')
  await count.fill('11')
  await expect(panel).toContainText('共 11 张 · 单笔上限 10 张 · 11 笔')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await panel.getByRole('button', { name: '确认分张生成' }).click()
  const results = panel.getByRole('status')
  await expect(results).toHaveCount(11, { timeout: 30000 })
  const pending = await results.allTextContents()
  assert.ok(pending.every((s) => /pending|running/u.test(s)))
  assert.equal(posted.length, 11)
  await page.reload()
  await select()
  await profile.selectOption('ic-image-async')
  await count.fill('11')
  await panel.getByRole('button', { name: '查询原单' }).click()
  await expect(results).toHaveCount(11, { timeout: 30000 })
  const complete = await results.allTextContents()
  for (const [i, s] of complete.entries()) {
    const id = pending[i]!.split(' · ')[1]!
    assert.ok(s.includes(id) && s.includes('succeeded') && s.includes('av_'))
    assert.ok(collected[i]?.endsWith('/' + id + '?kind=image&count=1'))
  }
  assert.equal(posted.length, 11)
  assert.equal(collected.length, 11)
}
