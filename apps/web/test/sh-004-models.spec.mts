import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  clickAndAwait,
  loginAs,
  openModelSettingsDirect,
  recordTraffic,
} from './support/sh-004-models-web-flow.mts'
import {
  expectInvocationOutput,
  expectInvocationPinned,
  memberOverreachPut,
  refreshInvocation,
  submitInvocation,
  type InvocationInput,
  type InvocationSnapshot,
} from './support/sh-004-models-web-member.mts'
import { injectHiddenFields } from './support/sh-004-models-web-owner-scenarios.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

let services: ModelWebServices

const PARAMETERS_A = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
  temperature: { type: 'number', required: false, min: 0, max: 2, default: 0.2 },
  style: { type: 'enum', required: false, enum: ['concise', 'detailed'], default: 'concise' },
}

const PARAMETERS_B = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
  maxTokens: { type: 'integer', required: false, min: 1, max: 500, default: 64 },
}

const CONFIG_A = {
  provider: 'http',
  modelId: 'vendor-a-async-v1',
  credentialAlias: 'vendor-a',
  capabilities: ['text.generate', 'vision.analyze'],
  rateLimit: { maxRequests: 20, windowMs: 60_000 },
  providerOptions: { async: true },
  parameters: PARAMETERS_A,
}

const CONFIG_B = {
  provider: 'mock',
  modelId: 'vendor-b-sync-v2',
  credentialAlias: 'vendor-b',
  capabilities: ['text.generate'],
  rateLimit: null,
  providerOptions: {},
  parameters: PARAMETERS_B,
}

const CONFIG_REVOKED = {
  provider: 'mock',
  modelId: 'vendor-b-sync-revoked',
  credentialAlias: 'vendor-b',
  capabilities: ['text.generate'],
  rateLimit: null,
  providerOptions: {},
  parameters: {
    prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
  },
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startModelWebServices()
  for (const model of [CONFIG_A.modelId, CONFIG_B.modelId]) {
    await configureWebModelBudget(
      services.apiBase,
      { cookie: services.ownerCookie, userId: services.ownerUserId },
      {
        workspaceId: services.workspaceId,
        workbench: 'ic',
        model,
        operation: 'text.generate',
        alsoFund: [services.memberUserId],
      },
    )
  }
})

test.afterAll(async () => {
  await services?.close()
})

async function platformAdmin(
  method: 'POST' | 'PUT',
  path: string,
  body: unknown,
  expectedStatus: number,
): Promise<void> {
  const response = await fetch(`${services.apiBase}/v1/platform/models/admin${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: services.adminCookie,
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  expect(response.status, `${method} ${path}: ${text}`).toBe(expectedStatus)
}

async function createAndPublish(profileKey: string, config: Record<string, unknown>): Promise<void> {
  await platformAdmin(
    'POST',
    '/profiles',
    {
      profileKey,
      purpose: 'text.generate',
      displayName: `合成网页模型 ${profileKey}`,
      config,
    },
    201,
  )
  await platformAdmin('POST', `/profiles/${profileKey}/publish`, { changeSummary: '初始版本' }, 201)
}

async function refreshCapabilities(page: Page): Promise<void> {
  const response = page.waitForResponse(
    (result) =>
      result.request().method() === 'GET' && new URL(result.url()).pathname.endsWith('/models/capabilities'),
  )
  await page.getByTestId('model-settings-refresh').click()
  expect((await response).status()).toBe(200)
  await expect(page.getByTestId('model-settings-loading')).toHaveCount(0)
}

function option(page: Page, profileKey: string) {
  return page.locator(`[data-testid="model-profile-option"][data-profile-key="${profileKey}"]`)
}

type PinnedExpectation = {
  status: 'pending' | 'succeeded'
  configVersion: number
  modelId: string
  output: string
}

async function submitPinnedTask(
  page: Page,
  input: InvocationInput,
  expected: PinnedExpectation,
): Promise<InvocationSnapshot> {
  const task = await submitInvocation(page, input)
  expect(task.status).toBe(expected.status)
  expect(task.configVersion).toBe(expected.configVersion)
  expect(task.modelId).toBe(expected.modelId)
  await expectInvocationPinned(page, task, expected.configVersion, expected.modelId)
  if (expected.status === 'pending') {
    const done = await refreshInvocation(page, task.invocationId)
    expect(done.status).toBe('succeeded')
  }
  await expectInvocationOutput(page, task.invocationId, expected.output)
  return task
}

async function assertOwnerModelSelection(page: Page): Promise<void> {
  await expect(page.getByTestId('shared-catalog-readonly-notice')).toBeVisible()
  await expect(page.getByTestId('model-selection-panel')).toBeVisible()
  await expect(page.getByTestId('model-admin-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-credentials')).toHaveCount(0)
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '1')
  await expect(option(page, 'chat-default')).toHaveAttribute('data-available', 'true')
}

async function verifyVersionOne(page: Page): Promise<InvocationSnapshot> {
  return submitPinnedTask(
    page,
    {
      profileKey: 'chat-default',
      parameters: { prompt: '旧任务提示', temperature: '0.5', style: 'detailed' },
      inputText: '{"prompt":"旧任务"}',
    },
    {
      status: 'pending',
      configVersion: 1,
      modelId: 'vendor-a-async-v1',
      output: 'synthetic:vendor-a-async-v1:v1',
    },
  )
}

async function verifyVersionTwo(page: Page, task1: InvocationSnapshot): Promise<InvocationSnapshot> {
  await platformAdmin('PUT', '/profiles/chat-default', { config: CONFIG_B }, 200)
  await platformAdmin('POST', '/profiles/chat-default/publish', { changeSummary: '切换到同步模型' }, 201)
  await refreshCapabilities(page)
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '2')
  const task2 = await submitPinnedTask(
    page,
    {
      profileKey: 'chat-default',
      parameters: { prompt: '新任务提示', maxTokens: '128' },
      inputText: '{"prompt":"新任务"}',
    },
    {
      status: 'succeeded',
      configVersion: 2,
      modelId: 'vendor-b-sync-v2',
      output: 'synthetic:vendor-b-sync-v2:v2',
    },
  )
  const old1 = await refreshInvocation(page, task1.invocationId)
  expect(old1.configVersion).toBe(1)
  expect(old1.modelId).toBe('vendor-a-async-v1')
  await expectInvocationOutput(page, task1.invocationId, 'synthetic:vendor-a-async-v1:v1')
  return task2
}

async function verifyRollback(page: Page, task2: InvocationSnapshot): Promise<void> {
  await platformAdmin(
    'POST',
    '/profiles/chat-default/rollback',
    { targetVersion: 1, changeSummary: '回退到 v1 稳定模型' },
    201,
  )
  await refreshCapabilities(page)
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '3')
  await submitPinnedTask(
    page,
    {
      profileKey: 'chat-default',
      parameters: { prompt: '回退任务提示', temperature: '0.7', style: 'concise' },
      inputText: '{"prompt":"回退任务"}',
    },
    {
      status: 'pending',
      configVersion: 3,
      modelId: 'vendor-a-async-v1',
      output: 'synthetic:vendor-a-async-v1:v3',
    },
  )
  const old2 = await refreshInvocation(page, task2.invocationId)
  expect(old2.configVersion).toBe(2)
  expect(old2.modelId).toBe('vendor-b-sync-v2')
  await expectInvocationOutput(page, task2.invocationId, 'synthetic:vendor-b-sync-v2:v2')
}

async function assertRevokedModelUnavailable(page: Page): Promise<void> {
  await createAndPublish('revoked-model', CONFIG_REVOKED)
  await platformAdmin('POST', '/profiles/revoked-model/authorization', { state: 'revoked' }, 200)
  await refreshCapabilities(page)
  await expect(option(page, 'revoked-model')).toHaveAttribute('data-available', 'false')
  await expect(page.getByTestId('model-profile-radio-revoked-model')).toBeDisabled()
}

test('平台管理员发布与回退后，所有者选择模型并验证新旧任务固定版本', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  injectHiddenFields(services)
  await createAndPublish('chat-default', CONFIG_A)

  await loginAs(page, services)
  await openModelSettingsDirect(page, services, 'ic', 'owner')
  await assertOwnerModelSelection(page)
  const task1 = await verifyVersionOne(page)
  const task2 = await verifyVersionTwo(page, task1)
  await verifyRollback(page, task2)
  await assertRevokedModelUnavailable(page)

  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('普通成员仅可选择授权模型，越权修改共享目录被拒绝', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await loginAs(page, services, services.memberEmail)
  await openModelSettingsDirect(page, services, 'ic', 'member')

  await expect(page.getByTestId('model-settings-role-hint')).toBeVisible()
  await expect(page.getByTestId('model-selection-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-admin-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-credentials')).toHaveCount(0)
  await expect(option(page, 'chat-default')).toHaveAttribute('data-available', 'true')
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '3')
  await expect(option(page, 'revoked-model')).toHaveAttribute('data-available', 'false')
  await expect(page.getByTestId('model-profile-radio-revoked-model')).toBeDisabled()

  const pending = await submitInvocation(page, {
    profileKey: 'chat-default',
    parameters: { prompt: '成员合成调用', temperature: '0.3', style: 'concise' },
    inputText: '{"prompt":"成员合成调用"}',
  })
  expect(pending.status).toBe('pending')
  expect(pending.configVersion).toBe(3)
  expect(pending.modelId).toBe('vendor-a-async-v1')
  await expectInvocationPinned(page, pending, 3, 'vendor-a-async-v1')
  const done = await refreshInvocation(page, pending.invocationId)
  expect(done.status).toBe('succeeded')
  await expectInvocationOutput(page, pending.invocationId, 'synthetic:vendor-a-async-v1:v3')

  const overreach = await memberOverreachPut(page, services, CONFIG_B)
  expect(overreach.status).toBe(403)
  expect(overreach.body.code).toBe('PLATFORM_ADMIN_FORBIDDEN')

  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('SH-004 保存工作台默认 max_tokens，重开表单回填已保存值', async ({ page }, info) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await createAndPublish('token-limit-chat', {
    ...CONFIG_B,
    parameters: {
      max_tokens: { type: 'integer', min: 1, max: 32768, default: 97, required: false },
      temperature: { type: 'number', min: 0, max: 2, default: 0, required: false },
    },
  })
  await loginAs(page, services)
  await openModelSettingsDirect(page, services, 'ic', 'owner')
  const form = page.getByTestId('model-selection-form')
  await form.getByTestId('model-selection-profile').selectOption('token-limit-chat')
  const field = form.getByTestId('model-param-max_tokens')
  await expect(field).toHaveValue('97')
  await field.fill('768')
  const saved = await clickAndAwait(
    page,
    form.getByTestId('model-selection-save'),
    'PUT',
    '/selections/text.generate',
    200,
  )
  const body: unknown = await saved.json()
  expect(body).toEqual(
    expect.objectContaining({
      selection: expect.objectContaining({ defaultParameters: { temperature: 0, max_tokens: 768 } }),
    }),
  )
  await expect(page.getByTestId('model-selection-row')).toContainText('"max_tokens":768')
  await page.reload()
  await expect(form.getByTestId('model-selection-profile')).toHaveValue('token-limit-chat')
  await expect(field).toHaveValue('768')
  await expect(form.getByTestId('model-param-temperature')).toHaveValue('0')
  await page.getByTestId('model-selection-panel').screenshot({ path: info.outputPath('max-tokens.png') })
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('MP-VIDEO-PRICE 平台管理入口发布、更新与停用视频估价', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  for (const cookie of [services.memberCookie, services.ownerCookie, services.adminCookie]) {
    const split = cookie.indexOf('=')
    await page
      .context()
      .addCookies([{ url: services.webBase, name: cookie.slice(0, split), value: cookie.slice(split + 1) }])
    await page.goto(services.webBase + '/admin/roles')
    const link = page.getByRole('link', { name: '视频估价' })
    if (cookie !== services.adminCookie) {
      await expect(link).toHaveCount(0)
      await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
      await expect(page.getByRole('button', { name: '发布估价' })).toHaveCount(0)
      continue
    }
    await link.click({ timeout: 5000 })
  }
  await page.getByLabel('档案标识').fill('video-main')
  await page.getByRole('button', { name: '查询价格' }).click()
  const provider = page.getByRole('row').filter({ hasText: 'provider-1' })
  await expect(provider).toContainText('¥0.000000')
  await expect(provider.getByRole('button')).toHaveCount(0)
  await page.getByLabel('单价（元）').fill('0.18')
  await page.getByLabel('价格版本').fill('estimate-1')
  await page.getByRole('button', { name: '发布估价' }).click()
  await expect(page.getByRole('table')).toContainText('estimate-1')
  await page.getByRole('button', { name: '更新' }).first().click()
  await page.getByLabel('价格版本').fill('estimate-2')
  await page.getByLabel('单价（元）').fill('0.25')
  await page.getByRole('button', { name: '发布估价' }).click()
  await expect(page.getByRole('table')).toContainText('estimate-2')
  await page.getByRole('button', { name: '停用', exact: true }).first().click()
  await page.getByLabel('价格版本').fill('estimate-off')
  await page.getByRole('button', { name: '确认停用' }).click()
  await expect(page.getByRole('table')).toContainText('estimate-off')
  await expect(page.getByRole('table')).toContainText('已停用')
  expect(blocked).toEqual([])
  await page.reload()
  await expect(page.getByRole('row')).toHaveCount(5)
  await expect(page.getByRole('table')).toContainText('0.250000')
  await expect(page.getByRole('table')).toContainText('0.180000')
  await page.screenshot({ path: '../../.cache/mp-video-price-ui/prices.png', fullPage: true })
})
