import { expect, type Locator, type Page } from '@playwright/test'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
import type { ModelWebServices } from './sh-004-models-web-services.mts'

export type InvocationSnapshot = {
  invocationId: string
  status: string
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  credentialAlias: string
  parameters: Record<string, unknown>
  output: unknown
  error: unknown
}

export type InvocationInput = {
  profileKey?: string
  parameters?: Record<string, string | boolean>
  inputText: string
}

function invocationOf(payload: unknown): InvocationSnapshot {
  const record = payload as { invocation?: InvocationSnapshot } | null
  if (!record?.invocation || typeof record.invocation.invocationId !== 'string') {
    throw new Error('模型调用响应缺少 invocation')
  }
  return record.invocation
}

export function invocationItem(page: Page, invocationId: string): Locator {
  return page.locator(`[data-testid="model-invocation-item"][data-invocation-id="${invocationId}"]`)
}

async function selectCapability(page: Page, profileKey: string): Promise<void> {
  const radio = page.getByTestId(`model-profile-radio-${profileKey}`)
  await radio.check()
  await expect(radio).toBeChecked()
}

async function fillParameter(field: Locator, value: string | boolean): Promise<void> {
  if (typeof value === 'boolean') {
    if (value) await field.check()
    else await field.uncheck()
    return
  }
  const tag = await field.evaluate((element) => element.tagName)
  if (tag === 'SELECT') {
    await field.selectOption(value)
    return
  }
  await field.fill(value)
}

async function fillParameters(
  page: Page,
  parameters: Record<string, string | boolean> | undefined,
): Promise<void> {
  const form = page.getByTestId('model-invocation-form')
  for (const [name, value] of Object.entries(parameters ?? {})) {
    const field = form.getByTestId(`model-param-${name}`)
    await expect(field).toBeVisible()
    await fillParameter(field, value)
  }
}

export async function submitInvocation(page: Page, input: InvocationInput): Promise<InvocationSnapshot> {
  if (input.profileKey) await selectCapability(page, input.profileKey)
  await fillParameters(page, input.parameters)
  await page.getByTestId('model-invocation-input').fill(input.inputText)
  const response = await clickAndAwait(
    page,
    page.getByTestId('model-invocation-submit'),
    'POST',
    '/models/invocations',
    202,
  )
  const snapshot = invocationOf(await response.json())
  const item = invocationItem(page, snapshot.invocationId)
  await expect(item).toBeVisible()
  await expect(item).toHaveAttribute('data-status', snapshot.status)
  return snapshot
}

export async function refreshInvocation(page: Page, invocationId: string): Promise<InvocationSnapshot> {
  const item = invocationItem(page, invocationId)
  const response = await clickAndAwait(
    page,
    item.getByTestId('model-invocation-refresh'),
    'GET',
    `/models/invocations/${invocationId}`,
    200,
  )
  const snapshot = invocationOf(await response.json())
  await expect(item).toHaveAttribute('data-status', snapshot.status)
  return snapshot
}

export async function expectInvocationOutput(
  page: Page,
  invocationId: string,
  expectedText: string,
): Promise<void> {
  const output = invocationItem(page, invocationId).getByTestId('model-invocation-output')
  await expect(output).toContainText(expectedText)
}

export async function expectInvocationPinned(
  page: Page,
  snapshot: InvocationSnapshot,
  version: number,
  modelId: string,
): Promise<void> {
  const item = invocationItem(page, snapshot.invocationId)
  await expect(item).toHaveAttribute('data-config-version', String(version))
  await expect(item).toHaveAttribute('data-model-id', modelId)
  await expect(item.getByTestId('model-invocation-version')).toHaveText(`v${version} · ${modelId}`)
}

export type ProxyDenial = { status: number; body: Record<string, unknown> }

export async function memberOverreachPut(
  page: Page,
  services: ModelWebServices,
  config: Record<string, unknown>,
): Promise<ProxyDenial> {
  const path = `/api/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/ic/models/admin/profiles/chat-default`
  return page.evaluate(
    async ({ target, payload }) => {
      const response = await fetch(target, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ config: payload }),
      })
      const parsed: unknown = await response.json().catch(() => ({}))
      return {
        status: response.status,
        body:
          parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {},
      }
    },
    { target: path, payload: config },
  )
}
