import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAs } from './support/sh-004-models-web-flow.mts'
import type { ModelWebServices } from './support/sh-004-models-web-services.mts'
import {
  createAdminStateServices,
  expectOnlySectionPanels,
  invocationRequests,
  keyOf,
  openAdminSettings,
  openReadyModelSettings,
  ORIGINAL_WORKSPACE_NAME,
  providerSubmitCount,
  recordRequests,
  restoreTemperature,
  restoreWorkspaceName,
  sectionLoads,
  selectAdminDemo,
  settingsAuditCount,
  verifyAdminBaseline,
  verifyConcurrentRefresh,
  verifyModelSettingsKeyboard,
  writeRequestSummary,
  type RequestRecord,
} from './ui-admin-state-support.mts'

let services: ModelWebServices

test.beforeAll(async () => {
  services = await createAdminStateServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('UI-ADMIN-STATE 保真基线覆盖管理后台与模型设置的 390/820/1440 双主题、键盘焦点和只读请求边界', async ({
  page,
}) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await verifyAdminBaseline(page, services)
  await verifyModelSettingsKeyboard(page, services)
  await writeRequestSummary(requests)
  expect(requests.filter((entry) => entry.method !== 'GET' && !entry.path.startsWith('/api/auth/'))).toEqual(
    [],
  )
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 管理分区支持 URL 直达、刷新后退与按需加载', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await loginAs(page, services)
  const adminUrl = `${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}&workbench=ic`
  await page.goto(`${adminUrl}&section=logs`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expect(page.getByTestId('admin-section-panel-logs')).toBeVisible()
  await expect(page.getByTestId('admin-section-tab-logs')).toBeFocused()
  await expect(page.getByTestId('admin-logs-loading')).toHaveCount(0)
  await expectOnlySectionPanels(page, ['logs'])
  expect(sectionLoads(requests)).toEqual(['logs'])

  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expect(page.getByTestId('admin-section-panel-logs')).toBeVisible()
  await expect(page.getByTestId('admin-section-tab-logs')).toBeFocused()
  await expect(page.getByTestId('admin-logs-loading')).toHaveCount(0)

  requests.length = 0
  await page.getByTestId('admin-section-tab-settings').click()
  await expect(page).toHaveURL(/[?&]section=settings(?:&|$)/u)
  await expect(page.getByTestId('admin-settings-loading')).toHaveCount(0)
  await expect(page.getByTestId('admin-section-tab-settings')).toBeFocused()
  expect(sectionLoads(requests)).toEqual(['settings'])

  requests.length = 0
  await page.goBack()
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expect(page.getByTestId('admin-section-panel-logs')).toBeVisible()
  await expect(page.getByTestId('admin-section-tab-logs')).toBeFocused()
  expect(sectionLoads(requests)).toEqual([])

  requests.length = 0
  await page.goForward()
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'settings')
  await expect(page.getByTestId('admin-section-panel-settings')).toBeVisible()
  await expect(page.getByTestId('admin-section-tab-settings')).toBeFocused()
  expect(sectionLoads(requests)).toEqual([])
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 工作台级分区切台保留同分区且不预取其他分区', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await loginAs(page, services)
  const adminUrl = `${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}&workbench=ic`
  await page.goto(`${adminUrl}&section=logs`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expectOnlySectionPanels(page, ['logs'])
  expect(sectionLoads(requests)).toEqual(['logs'])

  requests.length = 0
  await page
    .locator(
      `[data-testid="admin-workbench-link"][data-workspace-id="${services.workspaceId}"][data-workbench="cy"]`,
    )
    .click()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expect(page).toHaveURL(/[?&]section=logs(?:&|$)/u)
  await expect(page.getByTestId('admin-section-tab-logs')).toBeFocused()
  await expect(page.getByTestId('admin-logs-loading')).toHaveCount(0)
  await expectOnlySectionPanels(page, ['logs'])
  expect(sectionLoads(requests)).toEqual(['logs'])
  expect(requests.filter((entry) => entry.method !== 'GET')).toEqual([])

  requests.length = 0
  await page
    .locator(
      `[data-testid="admin-workbench-link"][data-workspace-id="${services.workspaceId}"][data-workbench="ic"]`,
    )
    .click()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', 'ic')
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expect(page.getByTestId('admin-section-tab-logs')).toBeFocused()
  await expect(page.getByTestId('admin-logs-loading')).toHaveCount(0)
  expect(sectionLoads(requests)).toEqual(['logs'])

  requests.length = 0
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'logs')
  await expect(page.getByTestId('admin-section-panel-logs')).toBeVisible()
  await expect(page.getByTestId('admin-logs-loading')).toHaveCount(0)
  expect(sectionLoads(requests).filter((section) => section !== 'logs')).toEqual([])
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 空间级分区切台保留且未知分区安全回退', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await loginAs(page, services)
  const adminUrl = `${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}&workbench=ic`
  await page.goto(`${adminUrl}&section=settings`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'settings')
  await expect(page.getByTestId('admin-section-tab-settings')).toBeFocused()
  await expectOnlySectionPanels(page, ['settings'])
  expect(sectionLoads(requests)).toEqual(['settings'])

  requests.length = 0
  await page
    .locator(
      `[data-testid="admin-workbench-link"][data-workspace-id="${services.workspaceId}"][data-workbench="cy"]`,
    )
    .click()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'settings')
  await expect(page).toHaveURL(/[?&]section=settings(?:&|$)/u)
  await expect(page.getByTestId('admin-section-tab-settings')).toBeFocused()
  await expect(page.getByTestId('admin-settings-loading')).toHaveCount(0)
  await expectOnlySectionPanels(page, ['settings'])
  expect(sectionLoads(requests)).toEqual(['settings'])
  expect(requests.filter((entry) => entry.method !== 'GET')).toEqual([])

  requests.length = 0
  await page.goto(`${adminUrl}&section=not-a-section`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-active-section', 'users')
  await expect(page.getByTestId('admin-section-panel-users')).toBeVisible()
  await expect(page.getByTestId('admin-section-tab-users')).toBeFocused()
  await expect(page.getByTestId('admin-users-loading')).toHaveCount(0)
  await expectOnlySectionPanels(page, ['users'])
  expect(sectionLoads(requests)).toEqual(['users'])
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 模型调用同步重复提交只发起一次请求并只执行一次', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await openReadyModelSettings(page, services)
  await selectAdminDemo(page)
  await page.getByTestId('model-invocation-input').fill('{"prompt":"同步重复提交"}')
  const before = providerSubmitCount(services)
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>('[data-testid="model-invocation-form"]')
    if (!form) throw new Error('missing invocation form')
    form.requestSubmit()
    form.requestSubmit()
  })
  await expect(page.getByTestId('model-invocation-item')).toHaveCount(1, { timeout: 15_000 })
  await page.waitForTimeout(400)
  expect(invocationRequests(requests)).toHaveLength(1)
  expect(providerSubmitCount(services) - before).toBe(1)
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 模型调用失去回执后重试复用幂等键且不重复执行', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await openReadyModelSettings(page, services)
  await selectAdminDemo(page)
  await page.getByTestId('model-invocation-input').fill('{"prompt":"丢失回执重试"}')
  const before = providerSubmitCount(services)
  let loseFirstResponse = true
  await page.route('**/models/invocations', async (route) => {
    if (route.request().method() !== 'POST' || !loseFirstResponse) {
      await route.continue()
      return
    }
    loseFirstResponse = false
    await route.fetch()
    await route.abort('failed')
  })
  const submit = page.getByTestId('model-invocation-submit')
  await submit.click()
  await expect(page.getByTestId('model-invocation-form-error')).toBeVisible()
  await expect(submit).toBeEnabled()
  const retryResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/models/invocations'),
  )
  await submit.click()
  const response = await retryResponse
  expect(response.status()).toBe(200)
  expect(((await response.json()) as { replayed?: boolean }).replayed).toBe(true)
  await expect(page.getByTestId('model-invocation-item')).toHaveCount(1)
  await page.waitForTimeout(300)
  const submitted = invocationRequests(requests)
  expect(submitted).toHaveLength(2)
  expect(keyOf(submitted[0]!)).not.toBe('')
  expect(keyOf(submitted[1]!)).toBe(keyOf(submitted[0]!))
  expect(providerSubmitCount(services) - before).toBe(1)
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 调用记录并发刷新不同任务互不清除忙碌态', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await verifyConcurrentRefresh(page, services)
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 管理设置同步重复提交只写入一次并只增加一条审计', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  const nextName = `合成并发保存 ${Date.now()}`
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await openAdminSettings(page, services)
  await page.route('**/admin/settings', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.continue()
      return
    }
    await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 250))
    await route.continue()
  })
  try {
    await page.getByTestId('admin-settings-name').fill(nextName)
    await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>('[data-testid="admin-settings-form"]')
      if (!form) throw new Error('missing admin settings form')
      form.requestSubmit()
      form.requestSubmit()
    })
    await expect(page.getByTestId('admin-settings-notice')).toHaveAttribute('data-tone', 'ok', {
      timeout: 15_000,
    })
    await page.waitForTimeout(350)
    const puts = requests.filter((entry) => entry.method === 'PUT' && entry.path.endsWith('/admin/settings'))
    expect(puts).toHaveLength(1)
    expect(await settingsAuditCount(services, nextName)).toBe(1)
  } finally {
    await restoreWorkspaceName(services, ORIGINAL_WORKSPACE_NAME)
  }
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 管理设置刷新不覆盖未保存草稿', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await openAdminSettings(page, services)
  const input = page.getByTestId('admin-settings-name')
  const draft = '尚未保存的合成设置草稿'
  await input.fill(draft)
  const refreshed = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/admin/settings'),
  )
  await page.getByTestId('admin-refresh').click()
  expect((await refreshed).status()).toBe(200)
  await expect(input).toHaveValue(draft)
  expect(
    requests.filter((entry) => entry.method === 'PUT' && entry.path.endsWith('/admin/settings')),
  ).toEqual([])
  expect(blocked).toEqual([])
})

test('UI-ADMIN-STATE 默认模型同步重复保存只更新一次', async ({ page }) => {
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  await blockExternal(page, services.webBase, blocked)
  recordRequests(page, requests)
  await openReadyModelSettings(page, services)
  await page.getByTestId('model-selection-form').getByTestId('model-param-prompt').fill('默认调用提示词')
  await page.getByTestId('model-selection-form').getByTestId('model-param-temperature').fill('1')
  await page.route('**/models/selections/text.generate', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.continue()
      return
    }
    await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 250))
    await route.continue()
  })
  try {
    await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>('[data-testid="model-selection-form"]')
      if (!form) throw new Error('missing model selection form')
      form.requestSubmit()
      form.requestSubmit()
    })
    await expect(page.getByTestId('model-selection-row')).toContainText('"temperature":1', {
      timeout: 15_000,
    })
    await page.waitForTimeout(350)
    const puts = requests.filter(
      (entry) => entry.method === 'PUT' && entry.path.endsWith('/models/selections/text.generate'),
    )
    expect(puts).toHaveLength(1)
  } finally {
    await restoreTemperature(services, 0.6)
  }
  expect(blocked).toEqual([])
})
