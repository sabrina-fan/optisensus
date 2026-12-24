import { expect, type Locator, type Page, type Response } from '@playwright/test'
import { adminToken, privatePem, sessionSecret } from './identity-fixtures.mts'
import {
  modelWebScreenshot,
  type ModelWorkbench,
  type ModelWebServices,
} from './sh-004-models-web-services.mts'

export type RecordedRequest = { method: string; url: string }
export type RecordedResponse = { url: string; status: number; body: string }

export type ModelTraffic = {
  requests: RecordedRequest[]
  responses: RecordedResponse[]
  flush: () => Promise<void>
  adminRequests: () => RecordedRequest[]
  allText: () => string
}

export function recordTraffic(page: Page): ModelTraffic {
  const requests: RecordedRequest[] = []
  const responses: RecordedResponse[] = []
  const pending: Promise<void>[] = []
  page.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url() })
  })
  page.on('response', (response) => {
    const task = response
      .text()
      .then((body) => {
        responses.push({ url: response.url(), status: response.status(), body })
      })
      .catch(() => undefined)
    pending.push(task)
  })
  return {
    requests,
    responses,
    flush: async () => {
      await Promise.allSettled(pending)
    },
    adminRequests: () =>
      requests.filter((request) => new URL(request.url).pathname.includes('/models/admin')),
    allText: () => responses.map((response) => response.body).join('\n'),
  }
}

export async function loginAs(page: Page, services: ModelWebServices, email = services.email): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openModelSettingsFromDetail(page: Page, services: ModelWebServices): Promise<void> {
  await page.goto(`${services.webBase}/workbench/ic?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await modelWebScreenshot(page, '00-workbench-detail-entry.png')
  const link = page.getByTestId('detail-model-settings-link')
  await expect(link).toHaveAttribute(
    'href',
    `/workbench/settings/models?workspaceId=${services.workspaceId}&workbench=ic`,
  )
  await link.click()
  await waitSettingsPage(page, services, 'ic', 'owner')
}

export async function openModelSettingsDirect(
  page: Page,
  services: ModelWebServices,
  workbench: ModelWorkbench,
  role: string,
): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/settings/models?workspaceId=${services.workspaceId}&workbench=${workbench}`,
    { waitUntil: 'networkidle' },
  )
  await waitSettingsPage(page, services, workbench, role)
}

export async function waitSettingsPage(
  page: Page,
  services: ModelWebServices,
  workbench: ModelWorkbench,
  role: string,
): Promise<void> {
  const container = page.getByTestId('model-settings-page')
  await expect(container).toBeVisible()
  await expect(container).toHaveAttribute('data-workspace-id', services.workspaceId)
  await expect(container).toHaveAttribute('data-workbench', workbench)
  await expect(container).toHaveAttribute('data-role', role)
  await expect(page.getByTestId('model-settings-panel')).toHaveAttribute('data-role', role)
  await expect(page.getByTestId('model-settings-loading')).toHaveCount(0)
}

export async function switchWorkbench(page: Page, workbench: ModelWorkbench): Promise<void> {
  const link = page.locator(`[data-testid="model-settings-workbench-link"][data-workbench="${workbench}"]`)
  await expect(link).toBeVisible()
  await link.click()
  await expect(page.getByTestId('model-settings-page')).toHaveAttribute('data-workbench', workbench)
  await expect(page.getByTestId('model-settings-loading')).toHaveCount(0)
}

export async function clickAndAwait(
  page: Page,
  locator: Locator,
  method: string,
  suffix: string,
  status: number,
): Promise<Response> {
  const pending = page.waitForResponse(
    (response) => response.request().method() === method && new URL(response.url()).pathname.endsWith(suffix),
    { timeout: 15_000 },
  )
  await locator.click()
  const response = await pending
  expect(response.status(), `${method} ${suffix}`).toBe(status)
  return response
}

export async function pageText(page: Page): Promise<string> {
  const visible = await page.locator('body').innerText()
  const html = await page.content()
  return `${visible}\n${html}`
}

function forbiddenValues(services: ModelWebServices): string[] {
  return [
    'PRIVATE KEY',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    adminToken,
    sessionSecret,
    services.memberCookie,
    'synthetic-secret-vendor-a',
    'synthetic-secret-vendor-b',
    'synthetic-secret-vendor-cy',
    'SYNTHETIC_SH004_SECRET_MARKER',
    'SYNTHETIC_SH004_API_KEY_MARKER',
    'SYNTHETIC_SH004_TOKEN_MARKER',
    'SYNTHETIC_SH004_NESTED_SECRET',
  ]
}

export async function assertNoSecretLeak(
  page: Page,
  traffic: ModelTraffic,
  services: ModelWebServices,
): Promise<void> {
  await traffic.flush()
  const text = `${traffic.allText()}\n${await pageText(page)}`
  for (const forbidden of forbiddenValues(services)) {
    expect(text, '页面与网络响应不得包含密钥或注入隐藏字段').not.toContain(forbidden)
  }
  const output = services.apiOutput()
  for (const forbidden of [
    'synthetic-secret-vendor-a',
    'synthetic-secret-vendor-b',
    'synthetic-secret-vendor-cy',
    'SYNTHETIC_SH004_SECRET_MARKER',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    sessionSecret,
  ]) {
    expect(output, 'API 输出不得包含密钥').not.toContain(forbidden)
  }
}
