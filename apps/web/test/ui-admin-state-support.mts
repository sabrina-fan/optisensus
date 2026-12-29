import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { openAdminFromOverview, openAdminSection, seedAdminFixtures } from './support/ic-012-admin-flow.mts'
import { budgetEntitlementId } from './support/model-budget-web-api.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { loginAs, openModelSettingsDirect } from './support/sh-004-models-web-flow.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

const EVIDENCE_DIR = resolve(
  root,
  process.env.UI_ADMIN_STATE_EVIDENCE_DIR ?? '.cache/admin-settings-foundation-1229/current',
)
const WIDTHS = [390, 820, 1440] as const
const ALL_SECTIONS = ['users', 'settings', 'models', 'skills', 'usage', 'logs'] as const
const SECTION_PATTERNS: readonly [string, RegExp][] = [
  ['users', /\/admin\/users$/u],
  ['settings', /\/admin\/settings$/u],
  ['models', /\/models\/(?:capabilities|selections)$/u],
  ['skills', /(?:\/extensions$|\/prompts)/u],
  ['usage', /\/usage\/summary$/u],
  ['logs', /\/observability\/records$/u],
]

export const ORIGINAL_WORKSPACE_NAME = 'IC-012 管理空间'

export type RequestRecord = { method: string; path: string; body?: unknown }

export async function createAdminStateServices(): Promise<ModelWebServices> {
  const services = await startModelWebServices()
  await seedAdminFixtures(services)
  const entitlementId = await budgetEntitlementId(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    'ic',
  )
  const pricing = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/usage/pricing-rules`,
    {
      method: 'POST',
      cookie: services.ownerCookie,
      body: {
        entitlementId,
        taskKind: 'model_invocation',
        operation: 'text.generate',
        model: 'vendor-a-sync-v1',
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount: 100,
            estimateAmountCny: { currency: 'CNY', amount: '0.000100' },
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    },
  )
  expect(pricing.status, pricing.text).toBe(201)
  const amount = { currency: 'CNY' as const, amount: '0.000100' }
  services.simulator.setModelCost({
    profileKey: 'admin-demo',
    priceVersion: 'admin-state-test-v1',
    estimatedCny: amount,
    calculatedCny: amount,
    chargedCny: amount,
  })
  return services
}

function textBody(value: string | null): unknown {
  if (!value) return undefined
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

export function recordRequests(page: Page, records: RequestRecord[]): void {
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return
    records.push({
      method: request.method(),
      path: url.pathname,
      ...(request.postData() ? { body: textBody(request.postData()) } : {}),
    })
  })
}

async function capture(page: Page, name: string): Promise<void> {
  await mkdir(EVIDENCE_DIR, { recursive: true })
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolveFrame) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolveFrame())),
    )
  })
  await page.screenshot({
    path: resolve(EVIDENCE_DIR, `${name}.png`),
    fullPage: true,
    animations: 'disabled',
  })
}

async function captureMatrix(page: Page, prefix: string): Promise<void> {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await capture(page, `${prefix}-${width}-${colorScheme}`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

export async function writeRequestSummary(records: readonly RequestRecord[]): Promise<void> {
  await mkdir(EVIDENCE_DIR, { recursive: true })
  await writeFile(resolve(EVIDENCE_DIR, 'request-summary.json'), JSON.stringify(records, null, 2))
}

function sectionOf(entry: RequestRecord): string | null {
  if (entry.method !== 'GET' || !entry.path.startsWith('/api/workbench/')) return null
  return SECTION_PATTERNS.find(([, pattern]) => pattern.test(entry.path))?.[0] ?? null
}

export function sectionLoads(records: readonly RequestRecord[]): string[] {
  return records.map(sectionOf).filter((value): value is string => value !== null)
}

export async function expectOnlySectionPanels(page: Page, visible: readonly string[]): Promise<void> {
  for (const section of ALL_SECTIONS) {
    await expect(page.getByTestId(`admin-section-panel-${section}`)).toHaveCount(
      visible.includes(section) ? 1 : 0,
    )
  }
}

export function invocationRequests(records: readonly RequestRecord[]): RequestRecord[] {
  return records.filter((entry) => entry.method === 'POST' && entry.path.endsWith('/models/invocations'))
}

export function keyOf(record: RequestRecord): string {
  const body = record.body as { idempotencyKey?: unknown } | undefined
  return typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : ''
}

export function providerSubmitCount(services: ModelWebServices): number {
  return services.simulator.operations.filter((operation) => operation.kind === 'submit').length
}

export async function verifyAdminBaseline(page: Page, services: ModelWebServices): Promise<void> {
  await loginAs(page, services)
  await openAdminFromOverview(page, services)
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await captureMatrix(page, 'admin-users')

  const usersTab = page.getByTestId('admin-section-tab-users')
  const settingsTab = page.getByTestId('admin-section-tab-settings')
  await usersTab.focus()
  await page.keyboard.press('ArrowRight')
  await expect(settingsTab).toBeFocused()
  await expect(settingsTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('admin-settings-loading')).toHaveCount(0)
  await page.keyboard.press('Home')
  await expect(usersTab).toBeFocused()
  await expect(page.getByTestId('admin-users-section')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(settingsTab).toBeFocused()
  await captureMatrix(page, 'admin-settings')
  await openAdminSection(page, 'logs')
  await page.getByTestId('admin-section-tab-usage').click()
  await expect(page.getByTestId('admin-usage-loading')).toHaveCount(0)
  await capture(page, 'admin-usage-1440-light')
}

export async function verifyModelSettingsKeyboard(page: Page, services: ModelWebServices): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(
    `${services.webBase}/workbench/settings/models?workspaceId=${services.workspaceId}&workbench=ic`,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('model-settings-page')).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('model-settings-loading')).toHaveCount(0)
  const radio = page.getByTestId('model-profile-radio-admin-demo')
  await radio.focus()
  await page.keyboard.press('Space')
  await expect(radio).toBeChecked()
  const input = page.getByTestId('model-invocation-input')
  await expect(page.getByTestId('model-invocation-form')).toBeVisible()
  await input.fill('{"prompt":"保真回归"}')
  const original = await input.elementHandle()
  await input.press('Escape')
  const toggle = page.getByRole('button', { name: '调用详情' })
  await expect(toggle).toBeFocused()
  await toggle.press('Enter')
  await expect(input).toHaveValue('{"prompt":"保真回归"}')
  expect(await original?.evaluate((element) => element.isConnected)).toBe(true)
  await captureMatrix(page, 'model-settings')
}

export async function openReadyModelSettings(page: Page, services: ModelWebServices): Promise<void> {
  await loginAs(page, services)
  await openModelSettingsDirect(page, services, 'ic', 'admin')
}

export async function selectAdminDemo(page: Page): Promise<void> {
  const radio = page.getByTestId('model-profile-radio-admin-demo')
  await radio.check()
  await expect(radio).toBeChecked()
  await expect(page.getByTestId('model-invocation-form')).toBeVisible()
  await page.getByTestId('model-invocation-form').getByTestId('model-param-prompt').fill('合成调用提示词')
}

export async function openAdminSettings(page: Page, services: ModelWebServices): Promise<void> {
  await loginAs(page, services)
  await openAdminFromOverview(page, services)
  await openAdminSection(page, 'settings')
  await expect(page.getByTestId('admin-settings-loading')).toHaveCount(0)
}

async function submitInvocation(page: Page, prompt: string): Promise<string> {
  await page.getByTestId('model-invocation-input').fill(JSON.stringify({ prompt }))
  const response = page.waitForResponse(
    (result) =>
      result.request().method() === 'POST' && new URL(result.url()).pathname.endsWith('/models/invocations'),
  )
  await page.getByTestId('model-invocation-submit').click()
  const result = await response
  expect(result.status()).toBe(202)
  const payload = (await result.json()) as { invocation: { invocationId: string } }
  return payload.invocation.invocationId
}

export async function verifyConcurrentRefresh(page: Page, services: ModelWebServices): Promise<void> {
  await openReadyModelSettings(page, services)
  await selectAdminDemo(page)
  const firstId = await submitInvocation(page, '并发刷新一')
  const secondId = await submitInvocation(page, '并发刷新二')
  const first = page.locator(`[data-testid="model-invocation-item"][data-invocation-id="${firstId}"]`)
  const second = page.locator(`[data-testid="model-invocation-item"][data-invocation-id="${secondId}"]`)
  const firstRefresh = first.getByTestId('model-invocation-refresh')
  const secondRefresh = second.getByTestId('model-invocation-refresh')
  let releaseFirst: (() => void) | undefined
  const firstGate = new Promise<void>((resolveGate) => {
    releaseFirst = resolveGate
  })
  let markFirstStarted: (() => void) | undefined
  const firstStarted = new Promise<void>((resolveStarted) => {
    markFirstStarted = resolveStarted
  })
  await page.route(`**/models/invocations/${firstId}`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    markFirstStarted?.()
    await firstGate
    await route.continue()
  })
  try {
    await firstRefresh.click()
    await firstStarted
    await expect(firstRefresh).toBeDisabled()
    const secondResponse = page.waitForResponse(
      (result) =>
        result.request().method() === 'GET' &&
        new URL(result.url()).pathname.endsWith(`/models/invocations/${secondId}`),
    )
    await secondRefresh.click()
    expect((await secondResponse).status()).toBe(200)
    await expect(secondRefresh).toBeEnabled()
    await expect(firstRefresh).toBeDisabled()
    const firstResponse = page.waitForResponse(
      (result) =>
        result.request().method() === 'GET' &&
        new URL(result.url()).pathname.endsWith(`/models/invocations/${firstId}`),
    )
    releaseFirst?.()
    expect((await firstResponse).status()).toBe(200)
    await expect(firstRefresh).toBeEnabled()
  } finally {
    releaseFirst?.()
  }
}

export async function settingsAuditCount(services: ModelWebServices, name: string): Promise<number> {
  const response = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/observability/audit?action=admin.settings.update`,
    { cookie: services.ownerCookie },
  )
  expect(response.status, response.text).toBe(200)
  const records = response.body.records as { resultSummary?: { name?: string } | null }[]
  return records.filter((record) => record.resultSummary?.name === name).length
}

export async function restoreWorkspaceName(services: ModelWebServices, name: string): Promise<void> {
  await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/settings`,
    { method: 'PUT', cookie: services.ownerCookie, body: { name } },
  )
}

export async function restoreTemperature(services: ModelWebServices, value: number): Promise<void> {
  await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/models/selections/text.generate`,
    {
      method: 'PUT',
      cookie: services.ownerCookie,
      body: { profileKey: 'admin-demo', defaultParameters: { temperature: value } },
    },
  )
}
