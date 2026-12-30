import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Page } from '@playwright/test'
import { expect, test } from 'vitest'

const inventory = {
  features: [
    { id: 'IC-007', name: '画布项目', groups: ['ic.image'] },
    { id: 'CY-001', name: '剪辑工程', groups: [] },
  ],
  catalog: { 'ic.image': ['listProjects', 'upload'] },
  remaining: ['apps/web/app/example.tsx'],
}

const api = {
  features: ['IC-007', 'CY-001'],
  operation: '查询项目列表',
  entry: 'apps/web/app/demo.tsx',
  client: 'ic.image.listProjects',
  method: 'GET',
  path: '/api/{workspaceId}/projects',
  test: 'apps/web/test/demo.mts',
  kind: 'api',
  reason: '合成样例 · 两个工作台共用',
}

const missing = {
  features: ['CY-001'],
  entry: '',
  client: '',
  method: '',
  path: '',
  test: '',
  reason: '缺少操作入口和测试',
}

const injection = '</script><img src=x onerror=alert(1)>"&'

const operationsInput = {
  ...inventory,
  operations: [
    api,
    {
      ...api,
      features: ['IC-007'],
      operation: '上传图片',
      client: 'ic.image.upload',
      path: '{grantUrl}',
      method: 'PUT',
      test: '',
      reason: '缺少授权直传测试',
    },
    { ...missing, kind: 'gap', operation: '导出工程' },
    { ...missing, kind: 'pending', operation: '共享工程' },
    { ...missing, kind: 'local', operation: '本地预览', entry: api.entry, test: api.test, reason: injection },
    { ...missing, kind: 'server', operation: '服务端归档' },
  ],
}

async function inspect(input: object, check: (page: Page) => Promise<void>) {
  mkdirSync('.cache', { recursive: true })
  const cwd = mkdtempSync('.cache/report-')
  const dir = cwd + '/.cache/business-api'
  const browser = await chromium.launch()
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(dir + '/coverage.json', JSON.stringify(input))
    execFileSync(process.execPath, [resolve('tools/dev/business-api-report.mts')], { cwd, timeout: 5000 })
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const url = pathToFileURL(resolve(dir, 'coverage.html')).href
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      if (route.request().url() === url) return route.continue()
      errors.push(route.request().url())
      return route.abort()
    })
    await page.goto(url)
    await check(page)
    expect(errors).toEqual([])
  } finally {
    await browser.close()
    rmSync(cwd, { recursive: true, force: true })
  }
}

test('缺少操作清单时仍可核查功能、客户端目录和剩余请求', async () => {
  await inspect(inventory, async (page) => {
    expect(await page.getByText(/缺少 operations/).isVisible()).toBe(true)
    expect(await page.getByText('apps/web/app/example.tsx').isVisible()).toBe(true)
    await page.getByLabel('客户端').fill('listprojects')
    expect(await page.locator('summary:visible').allTextContents()).toEqual([
      expect.stringContaining('IC-007'),
    ])
    await page.locator('summary:visible').click()
    expect(await page.getByText(/ic.image.upload/).isVisible()).toBe(true)
  })
})

async function verifyOperations(page: Page) {
  page.setDefaultTimeout(2000)
  const visible = page.locator('summary:visible')
  expect(await visible.count()).toBe(6)
  await visible.first().click()
  expect(await page.getByText(api.test, { exact: true }).first().isVisible()).toBe(true)
  if (process.env.REPORT_SCREENSHOT === '1')
    await page.screenshot({ path: '.cache/business-api/report.png', fullPage: true })
  await page.getByLabel('工作台').selectOption('CY')
  expect(await visible.count()).toBe(5)
  await page.getByLabel('功能 / 关键字').fill('ic-007')
  await page.getByLabel('接口路径').fill('{workspaceId}')
  await page.getByLabel('客户端').fill('image.list')
  expect(await visible.allTextContents()).toEqual([expect.stringContaining('查询项目列表')])
  await page.getByLabel('测试证据').selectOption('missing')
  expect(await page.getByText(/没有匹配/).isVisible()).toBe(true)
  await page.getByText('重置').click()
  await page.getByLabel('仅看未覆盖或缺证据').check()
  expect(await visible.count()).toBe(4)
  await page.getByLabel('功能 / 关键字').fill('直传')
  expect(await visible.allTextContents()).toEqual([expect.stringContaining('上传图片')])
  await page.getByText('重置').click()
  await visible.filter({ hasText: '本地预览' }).click()
  expect(await page.getByText(injection, { exact: true }).isVisible()).toBe(true)
  expect(await page.locator('img').count()).toBe(0)
}

test('逐项筛选共用接口、缺口和证据，原样展示不可信文本', async () => {
  await inspect(operationsInput, verifyOperations)
})
