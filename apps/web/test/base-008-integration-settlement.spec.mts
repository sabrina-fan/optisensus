import { auditAuxiliaryPages } from './support/ui-auxiliary.mts'
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import { startTaskHarness, type TaskHarness } from '../../api/test/support/tasks-http-harness.mts'
import { usageClient } from '../../api/test/support/usage-http-harness.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { root, webDir, webEntry } from './support/identity-fixtures.mts'

test.use({ trace: 'off', viewport: { width: 1368, height: 950 } })

async function assets(page: Page, base: string, projectId: string) {
  const version = {
    versionId: 'av-synthetic-1',
    fileName: '合成样片.png',
    versionNumber: 1,
    byteSize: 24,
    contentType: 'image/png',
    sha256: 'a'.repeat(64),
    createdAt: '2026-12-24T00:00:00Z',
  }
  const asset = {
    id: 'asset-synthetic-1',
    projectId,
    name: '合成样片',
    category: 'image',
    purpose: 'reference',
    status: 'active',
    versionCount: 1,
    currentVersion: version,
    canWrite: true,
  }
  const path = base + '/projects/' + projectId + '/assets'
  await page.route(path, (route) => route.fulfill({ json: { status: 'ok', assets: [asset] } }))
  await page.route(path + '/' + asset.id, (route) =>
    route.fulfill({ json: { status: 'ok', asset: { ...asset, versions: [version] } } }),
  )
}

async function dispatch(page: Page, h: TaskHarness, origin: string) {
  const sc = await h.scenario('ic')
  const { workspaceId, account } = sc.group
  await usageClient(h).configure(sc, {
    model: 'integration-frame',
    taskKind: 'node_frame',
    limits: { fee: 100000, duration: 100000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
    cny: { limit: '0.100000', estimate: '0.000300' },
  })
  const base = origin + '/api/workbench/workspaces/' + workspaceId + '/workbenches/ic'
  await assets(page, base, sc.project.id)
  await login(page, origin, account.cookie)
  const posts: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().startsWith(base))
      posts.push(new URL(request.url()).pathname.split('/').at(-1)!)
  })
  await page.goto(origin + '/workbench/integration?workspaceId=' + workspaceId)
  await page.getByTestId('integration-create-task').click({ timeout: 10000 })
  const result = page.getByTestId('integration-result')
  await expect(result).toHaveAttribute('data-ledger-count', '2')
  await expect(result).toHaveAttribute('data-status', 'accepted')
  const taskId = await result.getAttribute('data-task-id')
  const executionId = await result.getAttribute('data-execution-id')
  if (!taskId || !executionId) throw Error('缺少联调任务或执行编号')
  const path = '/summary?taskId=' + taskId
  const current = () => h.usage(sc, 'GET', path)
  const reserved = await current()
  expect(reserved.status).toBe(200)
  h.simulator.complete(executionId)
  return { posts, result, current, reserved: reserved.body, url: base + '/usage' + path }
}

async function withIntegration(
  page: Page,
  check: (state: Awaited<ReturnType<typeof dispatch>>) => Promise<void>,
) {
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
  const h = await startTaskHarness({ extraEnv: { OPTISENSUS_PUBLIC_WEB_URL: origin } })
  try {
    const web = await startOnPort(port, {
      args: [webEntry],
      cwd: webDir,
      env: () => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: h.base,
        OPTISENSUS_PUBLIC_WEB_URL: origin,
      }),
      health: () => origin + '/api/health',
      label: 'BASE-008 正式联调页',
    })
    try {
      await check(await dispatch(page, h, origin))
      expect(blocked).toEqual([])
    } finally {
      await web.stop()
    }
  } finally {
    await h.close()
  }
}

test('BASE-008 成功后首次读到旧预占，网页只读重查同一任务的两笔结算', async ({ page }) => {
  await withIntegration(page, async ({ posts, result, current, reserved, url }) => {
    await page.route(url, (route) => route.fulfill({ json: reserved }), { times: 1 })
    await page.getByTestId('integration-reconcile').click()
    await expect(result).toHaveAttribute('data-status', 'succeeded')
    await expect(result).toHaveAttribute('data-busy', 'false')
    expect((await current()).body).toMatchObject({ counts: { ledgerEntries: 4 } })
    await expect(result).toHaveAttribute('data-ledger-count', '4')
    await expect(page.locator('[data-testid="integration-reservation"][data-status="settled"]')).toHaveCount(
      2,
    )
    await expect(page.getByTestId('integration-total-cny-settled')).toHaveText('0.000360 元')
    expect(posts).toEqual(['tasks', 'reconcile', 'reconcile'])
    await page
      .getByTestId('integration-ledger')
      .screenshot({ path: resolve(root, '.cache/base008/settled.png') })
  })
})

test('BASE-008 结算持续待核时停止自动查询，可手动只读重查', async ({ page }) => {
  await withIntegration(page, async ({ posts, result, reserved, url }) => {
    let reads = 0
    let delayed = true
    await page.route(url, (route) => {
      reads++
      return delayed ? route.fulfill({ json: reserved }) : route.continue()
    })
    await page.getByTestId('integration-reconcile').click()
    await expect(result).toHaveAttribute('data-status', 'succeeded')
    const retry = page.getByRole('button', { name: '重查账本' })
    await expect(retry).toBeEnabled({ timeout: 12000 })
    await expect(page.getByRole('status').filter({ hasText: '结算待核对' })).toBeVisible()
    await expect(result).toHaveAttribute('data-ledger-count', '2')
    await expect(page.locator('[data-testid="integration-reservation"][data-status="reserved"]')).toHaveCount(
      2,
    )
    expect(reads).toBeGreaterThan(1)
    expect(reads).toBeLessThanOrEqual(6)
    const before = reads
    await page
      .getByTestId('integration-task-section')
      .screenshot({ path: resolve(root, '.cache/base008/pending.png') })
    await page.route(url, (route) => route.fulfill({ status: 503, json: { message: '账本暂不可读' } }), {
      times: 1,
    })
    await retry.click()
    const pending = page.getByRole('status').filter({ hasText: '结算待核对' })
    await expect(page.getByTestId('integration-error')).toContainText('账本暂不可读')
    await expect(result).toHaveAttribute('data-ledger-count', '2')
    await retry.click()
    await expect(retry).toBeEnabled()
    await expect(page.getByTestId('integration-error')).toHaveCount(0)
    await expect(pending).toHaveText('任务已成功，结算待核对。')
    expect(reads).toBe(before + 1)
    delayed = false
    await retry.click()
    await expect(result).toHaveAttribute('data-ledger-count', '4')
    await expect(retry).toHaveCount(0)
    expect(reads).toBe(before + 2)
    expect(posts).toEqual(['tasks', 'reconcile', 'reconcile'])
  })
})

test('BASE-008 成功后账本首次读取失败，保留同一任务预占并在重查成功后清除错误', async ({ page }) => {
  await withIntegration(page, async ({ posts, result, url }) => {
    let unavailable = true
    await page.route(url, (route) =>
      unavailable ? route.fulfill({ status: 503, json: { message: '账本暂不可读' } }) : route.continue(),
    )
    await page.getByTestId('integration-reconcile').click()
    await expect(result).toHaveAttribute('data-status', 'succeeded')
    await expect(result).toHaveAttribute('data-busy', 'false')
    await expect(result).toHaveAttribute('data-ledger-count', '2')
    const retry = page.getByRole('button', { name: '重查账本' })
    await expect(retry).toBeEnabled()
    await expect(page.getByText(/账本暂不可读/).first()).toBeVisible()
    unavailable = false
    await retry.click()
    await expect(result).toHaveAttribute('data-ledger-count', '4')
    await expect(page.getByText(/账本暂不可读/)).toHaveCount(0)
    expect(posts).toEqual(['tasks', 'reconcile', 'reconcile'])
  })
})

test('UI-UX-ALL 联调账本、服务检查、状态预览与注册关闭的三宽键盘路径', async ({ page }) => {
  await withIntegration(page, async ({ result, url, posts }) => {
    await expect(page.getByTestId('integration-page')).toHaveAttribute('data-state', 'ready')
    await expect(page.locator('[data-layout="management"]')).toHaveAttribute('data-scroll', 'flow')
    const main = page.getByRole('region', { name: '联调任务与结算' })
    await expect(main.getByTestId('integration-asset-section')).toBeVisible()
    await expect(main.getByTestId('integration-task-section')).toBeVisible()
    await expect(main.getByTestId('integration-ledger')).toBeVisible()
    await expect(main.locator('summary').filter({ hasText: '技术详情' })).toBeVisible()
    await auditAuxiliaryPages(page, result, url)
    expect(posts).toEqual(['tasks', 'reconcile', 'reconcile'])
  })
})
