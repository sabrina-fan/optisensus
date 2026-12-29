import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { budgetEntitlementId } from './model-budget-web-api.mts'
import { root } from './identity-fixtures.mts'
import { permissionApiRequest } from './permissions-web-api.mts'
import { loginAs } from './sh-004-models-web-flow.mts'
import type { ModelWebServices } from './sh-004-models-web-services.mts'

const IC012_SCREENSHOT_DIR = resolve(root, '.scratch/delivery/evidence/ic-012')

const ADMIN_PROFILE_KEY = 'admin-demo'
const ADMIN_PROFILE_NAME = '管理后台演示模型'
const ADMIN_PROMPT_TITLE = '管理技能条目'
const ADMIN_PROMPT_CATEGORY = '管理技能分类'
const ADMIN_PROMPT_CATEGORY_CODE = 'admin-skill'
const ADMIN_INITIAL_NAME = 'IC-012 管理空间'
export const ADMIN_UPDATED_NAME = 'IC-012 管理空间（已改名）'

export async function adminWebScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(IC012_SCREENSHOT_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: resolve(IC012_SCREENSHOT_DIR, name), fullPage: true })
}

export async function seedAdminFixtures(services: ModelWebServices): Promise<void> {
  const renamed = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/settings`,
    { method: 'PUT', cookie: services.ownerCookie, body: { name: ADMIN_INITIAL_NAME } },
  )
  assert.equal(renamed.status, 200, renamed.text)
  seedAdminModel(services)
  const base = `/v1/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/ic`
  const selection = await permissionApiRequest(services.apiBase, `${base}/models/selections/text.generate`, {
    method: 'PUT',
    cookie: services.ownerCookie,
    body: { profileKey: ADMIN_PROFILE_KEY, defaultParameters: { temperature: 0.6 } },
  })
  assert.equal(selection.status, 200, selection.text)
  const category = await permissionApiRequest(services.apiBase, `${base}/prompts/categories`, {
    method: 'POST',
    cookie: services.ownerCookie,
    body: { code: ADMIN_PROMPT_CATEGORY_CODE, name: ADMIN_PROMPT_CATEGORY },
  })
  assert.equal(category.status, 201, category.text)
  const prompt = await permissionApiRequest(services.apiBase, `${base}/prompts`, {
    method: 'POST',
    cookie: services.ownerCookie,
    body: {
      categoryCode: ADMIN_PROMPT_CATEGORY_CODE,
      title: ADMIN_PROMPT_TITLE,
      promptText: '合成技能正文，用于管理后台核对。',
      tags: ['管理'],
    },
  })
  assert.equal(prompt.status, 201, prompt.text)
  const entitlementId = await budgetEntitlementId(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    'ic',
  )
  const budget = await permissionApiRequest(services.apiBase, `${base}/usage/budgets`, {
    method: 'PUT',
    cookie: services.ownerCookie,
    body: {
      entitlementId,
      userId: services.ownerUserId,
      model: 'vendor-a-sync-v1',
      unit: 'provider_fee_micros',
      limitAmount: 100000,
      limitAmountCny: { currency: 'CNY', amount: '0.100000' },
    },
  })
  assert.equal(budget.status, 200, budget.text)
}

function seedAdminModel(services: ModelWebServices): void {
  services.simulator.seedProfile(services.namespaces.ic, {
    purpose: 'text.generate',
    profileKey: ADMIN_PROFILE_KEY,
    displayName: ADMIN_PROFILE_NAME,
    modelId: 'vendor-a-sync-v1',
    provider: 'http',
    credentialAlias: 'vendor-a',
    capabilities: ['text.generate'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
    },
  })
}

export async function assertAdminModels(page: Page, workbench: 'ic' | 'cy'): Promise<void> {
  await openAdminSection(page, 'models')
  const row = page.getByTestId('admin-model-profile-row')
  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-profile-key', ADMIN_PROFILE_KEY)
  await expect(row).toHaveAttribute('data-available', 'true')
  await expect(row).toContainText(ADMIN_PROFILE_NAME)
  await expect(row).toContainText('text.generate')
  await expect(row).toContainText('v1')
  const count = page.getByTestId('admin-models-count')
  await expect(count).toHaveText(workbench === 'ic' ? '1 已授权 · 1 默认项' : '1 已授权 · 0 默认项')
  if (workbench === 'ic') await expect(row).toContainText('本工作台默认')
  else await expect(row).not.toContainText('本工作台默认')
  const section = page.getByTestId('admin-models-section')
  await expect(section.getByTestId('admin-model-credential-row')).toHaveCount(0)
  await expect(section).not.toContainText(/vendor-a|vendor-b|vendor-cy/u)
  await expect(section.locator('input, button, form')).toHaveCount(0)
}

export async function openAdminFromOverview(page: Page, services: ModelWebServices): Promise<void> {
  await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
  const card = page.locator(`[data-testid="workspace-item"][data-workspace-id="${services.workspaceId}"]`)
  await expect(card).toBeVisible()
  const link = card.getByTestId('workspace-admin-link')
  await expect(link).toHaveAttribute('href', `/workbench/admin?workspaceId=${services.workspaceId}`)
  await link.click()
  await expect(page.getByTestId('admin-console-page')).toBeVisible()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute(
    'data-workspace-id',
    services.workspaceId,
  )
  await selectWorkbenchIfNeeded(page, services.workspaceId, 'ic')
  await waitAdminReady(page, services)
}

async function selectWorkbenchIfNeeded(page: Page, workspaceId: string, workbench: string): Promise<void> {
  const current = await page.getByTestId('admin-console-page').getAttribute('data-workbench')
  if (current === workbench) return
  await page
    .locator(
      `[data-testid="admin-workbench-link"][data-workspace-id="${workspaceId}"][data-workbench="${workbench}"]`,
    )
    .click()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', workbench)
}

export async function openAdminSection(page: Page, section: string): Promise<void> {
  const tab = page.getByTestId(`admin-section-tab-${section}`)
  await expect(tab).toBeVisible()
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId(`admin-section-panel-${section}`)).toBeVisible()
  await expect(page.getByTestId(`admin-${section}-loading`)).toHaveCount(0)
}

async function waitAdminReady(page: Page, services: ModelWebServices): Promise<void> {
  const pageRoot = page.getByTestId('admin-console-page')
  await expect(pageRoot).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('admin-section-nav')).toBeVisible()
  await expect(page.getByTestId('admin-section-tab-users')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('admin-users-loading')).toHaveCount(0)
  await expect(page.getByTestId('admin-users-section')).toBeVisible()
  for (const section of ['settings', 'models', 'skills', 'usage', 'logs']) {
    await expect(page.getByTestId(`admin-section-panel-${section}`)).toHaveCount(0)
  }
  await expect(page.getByTestId('admin-workspace')).toHaveText(ADMIN_INITIAL_NAME)
  await expect(page.getByTestId('admin-role')).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('admin-workbench')).toHaveText('ic')
  await expect(page.getByTestId('admin-model-settings-link')).toHaveAttribute(
    'href',
    `/workbench/settings/models?workspaceId=${services.workspaceId}&workbench=ic`,
  )
  await expect(page.getByTestId('admin-user-row')).toHaveCount(2)
}

export async function assertOwnerSections(page: Page, services: ModelWebServices): Promise<void> {
  await openAdminSection(page, 'users')
  const users = page.getByTestId('admin-user-row')
  await expect(users.filter({ hasText: services.email })).toHaveCount(1)
  await expect(users.filter({ hasText: services.memberEmail })).toHaveCount(1)
  await expect(users.filter({ hasText: '工作台管理员' })).toHaveCount(1)
  await expect(users.filter({ hasText: '普通用户' })).toHaveCount(1)

  await assertAdminModels(page, 'ic')

  await openAdminSection(page, 'skills')
  await expect(page.getByTestId('admin-prompt-categories')).toContainText(ADMIN_PROMPT_CATEGORY)
  const promptRow = page.getByTestId('admin-prompt-row')
  await expect(promptRow).toHaveCount(1)
  await expect(promptRow).toContainText(ADMIN_PROMPT_TITLE)
  await expect(page.getByTestId('admin-extension-row')).toHaveCount(4)

  await openAdminSection(page, 'usage')
  const accountRow = page.getByTestId('admin-usage-account-row')
  await expect(accountRow).toHaveAttribute('data-unit', 'provider_fee_micros')
  await expect(page.getByTestId('admin-usage-limit')).toHaveText('100000')
  await expect(page.getByTestId('budget-unit-total')).toContainText('供应商费用（微元）')
  await expect(page.getByTestId('admin-usage-counts')).toContainText('预算账户 1')

  await openAdminSection(page, 'logs')
  await expect(page.getByTestId('admin-log-row').first()).toBeVisible()
  await openAdminSection(page, 'users')
}

export async function updateSettingsViaUi(
  page: Page,
  services: ModelWebServices,
  name: string,
): Promise<void> {
  await openAdminSection(page, 'logs')
  const auditRows = page.locator('[data-testid="admin-log-row"][data-action="admin.settings.update"]')
  const beforeCount = await auditRows.count()
  await openAdminSection(page, 'settings')
  await page.getByTestId('admin-settings-name').fill(name)
  const pending = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.endsWith(`/workspaces/${services.workspaceId}/admin/settings`),
    { timeout: 15_000 },
  )
  await page.getByTestId('admin-settings-submit').click()
  const response = await pending
  expect(response.status()).toBe(200)
  const notice = page.getByTestId('admin-settings-notice')
  await expect(notice).toHaveAttribute('data-tone', 'ok')
  await expect(notice).toContainText('设置已保存并记录审计')
  await expect(page.getByTestId('admin-workspace')).toHaveText(name)
  await expect(page.getByTestId('admin-panel-title')).toHaveText(name)
  await openAdminSection(page, 'logs')
  await expect(auditRows).toHaveCount(beforeCount + 1, { timeout: 15_000 })
  const latest = auditRows.last()
  await expect(latest).toBeVisible()
  await expect(latest).toHaveAttribute('data-category', 'audit')
  await expect(latest).toHaveAttribute('data-outcome', 'ok')
  await expect(latest).toHaveAttribute('data-actor-id', services.ownerUserId)
}

export async function verifyAuditViaApi(services: ModelWebServices, name: string): Promise<void> {
  const settings = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/settings`,
    { cookie: services.ownerCookie },
  )
  assert.equal(settings.status, 200)
  assert.equal((settings.body.workspace as { name: string }).name, name)
  const audit = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/observability/audit?action=admin.settings.update`,
    { cookie: services.ownerCookie },
  )
  assert.equal(audit.status, 200)
  const records = audit.body.records as {
    actorId: string | null
    resultSummary: { name?: string } | null
  }[]
  const record = records.find(
    (item) => item.actorId === services.ownerUserId && item.resultSummary?.name === name,
  )
  assert.ok(record, '缺少设置更新审计记录')
}

export async function switchAdminWorkbench(page: Page, workbench: string): Promise<void> {
  const panel = page.getByTestId('admin-console-panel')
  const active = await panel.getAttribute('data-active-section')
  if (!active) throw new Error('missing active admin section')
  await page.locator(`[data-testid="admin-workbench-link"][data-workbench="${workbench}"]`).click()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', workbench)
  await expect(panel).toHaveAttribute('data-active-section', active)
  const tab = page.getByTestId(`admin-section-tab-${active}`)
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tab).toBeFocused()
  await expect(page.getByTestId(`admin-${active}-loading`)).toHaveCount(0)
  await expect(page.getByTestId(`admin-section-panel-${active}`)).toBeVisible()
}

export async function verifyMemberDenied(page: Page, services: ModelWebServices): Promise<void> {
  await loginAs(page, services, services.memberEmail)
  const card = page.locator(`[data-testid="workspace-item"][data-workspace-id="${services.workspaceId}"]`)
  await expect(card).toBeVisible()
  await expect(card.getByTestId('workspace-admin-link')).toHaveCount(0)
  await page.goto(`${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('admin-console-denied')).toBeVisible()
  await expect(page.getByTestId('admin-console-page')).toHaveCount(0)
  const text = await page.locator('body').innerText()
  expect(text).not.toContain(services.email)
  expect(text).not.toContain(ADMIN_PROFILE_NAME)

  const paths = [
    `/v1/workbench/workspaces/${services.workspaceId}/admin/users`,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/settings`,
  ]
  for (const path of paths) {
    const response = await permissionApiRequest(services.apiBase, path, {
      cookie: services.memberCookie,
    })
    expect(response.status, `member GET ${path}`).toBe(403)
    expect(response.body.code).toBe('ROLE_FORBIDDEN')
  }
  const update = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/settings`,
    { method: 'PUT', cookie: services.memberCookie, body: { name: '越权改名' } },
  )
  expect(update.status).toBe(403)
  expect(update.body.code).toBe('ROLE_FORBIDDEN')
  const anonymous = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/users`,
  )
  expect(anonymous.status).toBe(401)
  const proxied = await page.evaluate(async (workspaceId) => {
    const result = await fetch(`/api/workbench/workspaces/${workspaceId}/admin/users`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    const body = (await result.json()) as { code?: string }
    return { status: result.status, code: body.code }
  }, services.workspaceId)
  expect(proxied).toEqual({ status: 403, code: 'ROLE_FORBIDDEN' })
  const proxiedUpdate = await page.evaluate(async (workspaceId) => {
    const result = await fetch(`/api/workbench/workspaces/${workspaceId}/admin/settings`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '越权改名' }),
    })
    const body = (await result.json()) as { code?: string }
    return { status: result.status, code: body.code }
  }, services.workspaceId)
  expect(proxiedUpdate).toEqual({ status: 403, code: 'ROLE_FORBIDDEN' })
}
