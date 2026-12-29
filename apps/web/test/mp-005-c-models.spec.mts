import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  loginAs,
  openModelSettingsDirect,
  recordTraffic,
  switchWorkbench,
} from './support/sh-004-models-web-flow.mts'
import {
  expectInvocationOutput,
  expectInvocationPinned,
  memberOverreachPut,
  refreshInvocation,
  submitInvocation,
} from './support/sh-004-models-web-member.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const screenshotDir = resolve(root, '.scratch/delivery/evidence/mp-005-c')

let services: ModelWebServices

async function shot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

async function platformAdminPost(path: string, body: unknown, expectedStatus: number): Promise<void> {
  const response = await fetch(`${services.apiBase}/v1/platform/models/admin${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: services.adminCookie,
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  expect(response.status, `${path}: ${text}`).toBe(expectedStatus)
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startModelWebServices()
  for (const model of ['vendor-a-async-v1']) {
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
  await platformAdminPost(
    '/profiles',
    {
      profileKey: 'shared-chat',
      purpose: 'text.generate',
      displayName: '租户共享对话模型',
      config: {
        provider: 'http',
        modelId: 'vendor-a-async-v1',
        credentialAlias: 'vendor-a',
        capabilities: ['text.generate'],
        parameters: {
          prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
          temperature: { type: 'number', required: false, min: 0, max: 2, default: 0.2 },
        },
        rateLimit: { maxRequests: 10, windowMs: 60_000 },
        providerOptions: { async: true },
      },
    },
    201,
  )
  await platformAdminPost('/profiles/shared-chat/publish', { changeSummary: '共享初版' }, 201)
  await platformAdminPost(
    '/profiles',
    {
      profileKey: 'revoked-model',
      purpose: 'text.generate',
      displayName: '已撤销共享模型',
      config: {
        provider: 'http',
        modelId: 'vendor-a-async-v2',
        credentialAlias: 'vendor-a',
        capabilities: ['text.generate'],
        parameters: {
          prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
        },
        rateLimit: null,
        providerOptions: {},
      },
    },
    201,
  )
  await platformAdminPost('/profiles/revoked-model/publish', { changeSummary: '待撤销' }, 201)
  await platformAdminPost('/profiles/revoked-model/authorization', { state: 'revoked' }, 200)
})

test.afterAll(async () => {
  await services?.close()
})

async function verifyAdminCatalog(page: Page) {
  await page.goto(`${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await page.getByTestId('admin-section-tab-models').click()
  await expect(page.getByTestId('admin-models-section')).toBeVisible()
  await expect(page.getByTestId('admin-models-profiles')).toBeVisible()
  await expect(page.getByTestId('admin-model-credentials')).toHaveCount(0)
  await shot(page, '04-admin-console-models-readonly.png')
}

test('MP-005-C 工作台管理员仅见共享只读目录并维护本工作台选择，越权写共享目录被拒', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await loginAs(page, services)
  await openModelSettingsDirect(page, services, 'ic', 'admin')
  await expect(page.getByTestId('model-settings-role')).toHaveText('工作台管理员')

  await expect(page.getByTestId('shared-catalog-readonly-notice')).toBeVisible()
  await expect(page.getByTestId('model-selection-panel')).toBeVisible()
  await expect(page.getByTestId('model-admin-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-profile-create-toggle')).toHaveCount(0)
  await expect(page.getByTestId('model-credentials')).toHaveCount(0)
  expect(traffic.adminRequests()).toEqual([])
  await expect(
    page.locator('[data-testid="model-profile-option"][data-profile-key="shared-chat"]'),
  ).toHaveAttribute('data-available', 'true')
  await expect(
    page.locator('[data-testid="model-profile-option"][data-profile-key="revoked-model"]'),
  ).toHaveAttribute('data-available', 'false')
  await shot(page, '01-owner-shared-readonly-and-selection.png')

  const form = page.getByTestId('model-selection-form')
  await form.getByTestId('model-param-prompt').fill('默认合成提示词')
  await form.getByTestId('model-param-temperature').fill('0.7')
  const savedPromise = page.waitForResponse(
    (res) =>
      res.request().method() === 'PUT' &&
      new URL(res.url()).pathname.endsWith('/models/selections/text.generate'),
  )
  await form.getByTestId('model-selection-save').click()
  expect((await savedPromise).status()).toBe(200)
  await expect(page.getByTestId('model-selections-table')).toBeVisible()
  await expect(page.getByTestId('model-profile-default-shared-chat')).toBeVisible()
  await shot(page, '02-owner-selection-saved.png')

  const overreach = await memberOverreachPut(page, services, {
    provider: 'mock',
    modelId: 'vendor-b-sync-tampered',
    credentialAlias: 'vendor-b',
    capabilities: ['text.generate'],
    parameters: { prompt: { type: 'string', required: true } },
    rateLimit: null,
    providerOptions: {},
  })
  expect(overreach.status).toBe(403)
  expect(overreach.body.code).toBe('PLATFORM_ADMIN_FORBIDDEN')

  await switchWorkbench(page, 'cy')
  await expect(page.getByTestId('model-selections-empty')).toBeVisible()
  await expect(
    page.locator('[data-testid="model-profile-option"][data-profile-key="shared-chat"]'),
  ).toHaveAttribute('data-available', 'true')
  await shot(page, '03-owner-cy-shared-catalog-isolated-selection.png')

  await verifyAdminCatalog(page)

  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('MP-005-C 普通成员仅可调用已授权共享模型，越权修改共享目录返回 403', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await loginAs(page, services, services.memberEmail)
  await openModelSettingsDirect(page, services, 'ic', 'member')

  await expect(page.getByTestId('model-selection-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-admin-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-settings-role-hint')).toBeVisible()
  expect(traffic.adminRequests()).toEqual([])

  const pending = await submitInvocation(page, {
    profileKey: 'shared-chat',
    parameters: { prompt: '成员共享调用', temperature: '0.3' },
    inputText: '{"prompt":"成员共享调用"}',
  })
  await expectInvocationPinned(page, pending, 1, 'vendor-a-async-v1')
  const done = await refreshInvocation(page, pending.invocationId)
  expect(done.status).toBe('succeeded')
  await expectInvocationOutput(page, pending.invocationId, 'synthetic:vendor-a-async-v1:v1')

  const overreach = await memberOverreachPut(page, services, {
    provider: 'mock',
    modelId: 'vendor-b-sync-tampered',
    credentialAlias: 'vendor-b',
    capabilities: ['text.generate'],
    parameters: { prompt: { type: 'string', required: true } },
    rateLimit: null,
    providerOptions: {},
  })
  expect(overreach.status).toBe(403)
  expect(overreach.body.code).toBe('PLATFORM_ADMIN_FORBIDDEN')
  await shot(page, '05-member-shared-invocation.png')

  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
