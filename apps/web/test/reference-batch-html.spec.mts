import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { context, serve } from './business-host-support.mts'
import { batchScripts, sourceFile, shore, street } from './reference-batch-fixtures.mts'

const origin = 'http://127.0.0.1'
const root = new URL('../public/asset-catalog/', import.meta.url)
async function openHtml(page: Page, write = true) {
  const scripts = await batchScripts()
  const state = await serve(page, scripts)
  state.canWrite = write
  const html = readFileSync(new URL('reference-batch.html', root), 'utf8')
  await page.route(origin + '/reference-batch.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: html.replace(/>\s*null\s*<\/script>/u, '>' + JSON.stringify(context('cy', write)) + '</script>'),
    }),
  )
  for (const name of ['catalog.css', 'reference-batch.css']) {
    await page.route(origin + '/' + name, (route) =>
      route.fulfill({ contentType: 'text/css', body: readFileSync(new URL(name, root), 'utf8') }),
    )
  }
  await page.goto(origin + '/reference-batch.html')
  return state
}

test('SH-REF-BATCH 独立 HTML 离线预览三格式，取消不写入、换号清空', async ({ page }) => {
  const state = await openHtml(page)
  const file = page.getByLabel('选择资料文件')
  await expect(file).toBeEnabled()
  for (const format of ['csv', 'xlsx', 'json']) {
    await file.setInputFiles(await sourceFile(format))
    await expect(page.getByRole('status')).toContainText('可导入 2 条')
    const row = page.locator('tbody tr')
    await expect(row).toHaveCount(4)
    await expect(row.first()).toContainText('雨后的江岸')
    await expect(row.nth(2)).toContainText(format === 'json' ? '与第 1 行重复' : '与第 2 行重复')
    await expect(row.last()).toContainText('缺少来源')
    if (format === 'json') break
    await page.getByRole('button', { name: '取消预览' }).click()
    await expect(row).toHaveCount(0)
  }
  await page.screenshot({ path: '../../.cache/refbatch/offline.png', fullPage: true })
  state.id = 'another'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('雨后的江岸')).toHaveCount(0)
  await expect(page.getByText(/访问已变化/)).toBeVisible()
  expect(state.blocked).toEqual([])
  expect(state.calls.every((p) => p === '/api/workbench' || p.endsWith('/projects'))).toBe(true)
})

test('SH-REF-BATCH HTML 单条客户端确认后写入，重试与修正文件跳过成功行', async ({ page }) => {
  const state = await openHtml(page)
  const calls: Record<string, unknown>[] = []
  await page.route(
    origin + '/api/workbench/workspaces/w/workbenches/cy/asset-catalog/references',
    (route) => {
      expect(route.request().method()).toBe('POST')
      const payload: unknown = route.request().postDataJSON()
      if (!payload || typeof payload !== 'object') throw new Error('缺少登记参数')
      const body = payload as Record<string, unknown>
      calls.push(body)
      if (calls.length === 2) return route.fulfill({ status: 503, json: { message: '服务暂不可用' } })
      const { requestId: _requestId, ...data } = body
      return route.fulfill({
        json: { status: 'ok', reference: { id: 'cat_' + calls.length, version: 'ref_1', ...data } },
      })
    },
  )
  const file = page.getByLabel('选择资料文件')
  await file.setInputFiles(await sourceFile('csv'))
  const status = page.getByRole('status')
  await expect(status).toContainText('可导入 2 条')
  expect(calls).toHaveLength(0)
  await page.getByRole('button', { name: '确认导入' }).dblclick()
  await expect(status).toContainText('待重试 1 条')
  expect(calls).toHaveLength(2)
  expect(calls[0]).toMatchObject({
    title: '雨后的江岸',
    scope: 'private',
    pendingVerification: true,
    sourceUrl: 'https://example.invalid/shore',
  })
  await page.getByRole('button', { name: '仅重试失败行' }).click()
  await expect(status).toContainText('已保存 2 条')
  expect(calls).toHaveLength(3)
  expect(calls[1]).toEqual(calls[2])
  await file.setInputFiles(
    await sourceFile('xlsx', [
      shore,
      street,
      ['补录', '远景', '手记', '2026-11-08T15:00:00Z', 'reference', '', '云海'],
    ]),
  )
  await expect(status).toContainText('可导入 1 条')
  await page.getByRole('button', { name: '确认导入' }).click()
  await expect(status).toContainText('已保存 3 条')
  expect(calls.map((item) => item.title)).toEqual(['雨后的江岸', '街角的早餐店', '街角的早餐店', '补录'])
  await expect(page.getByRole('button', { name: '确认导入' })).toHaveCount(0)
  expect(state.blocked).toEqual([])
})

test('SH-REF-BATCH HTML 只读账号不能导入', async ({ page }) => {
  const state = await openHtml(page, false)
  await expect(page.getByRole('status')).toContainText('没有导入权限')
  await expect(page.getByLabel('选择资料文件')).toBeHidden()
  expect(state.blocked).toEqual([])
})

test('SH-REF-BATCH 文件错误后恢复，窄屏可展开所有字段，写前失权不提交', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await openHtml(page)
  const file = page.getByLabel('选择资料文件')
  await file.setInputFiles({ name: '资料.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await expect(page.getByRole('status')).toContainText('JSON 格式错误')
  await file.setInputFiles(await sourceFile('xlsx'))
  const first = page.locator('tbody tr').first()
  await first.locator('summary').click()
  await expect(first.getByText('来源链接 · https://example.invalid/shore')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  state.canWrite = false
  await page.getByRole('button', { name: '确认导入' }).click()
  await expect(page.getByText(/访问已变化/)).toBeVisible()
  expect(state.blocked).toEqual([])
})
