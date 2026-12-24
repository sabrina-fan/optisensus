import { expect, type Page } from '@playwright/test'
import { stringField, waitForLogs, waitForTrace, type LogEntry } from './sh-004-models-web-audit.mts'
import {
  expectInvocationOutput,
  expectInvocationPinned,
  memberOverreachPut,
  refreshInvocation,
  submitInvocation,
} from './sh-004-models-web-member.mts'
import { modelWebScreenshot, type ModelWebServices } from './sh-004-models-web-services.mts'

const TAMPER_PARAMETERS = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
  maxTokens: { type: 'integer', required: false, min: 1, max: 500, default: 64 },
}

export const TAMPER_CONFIG = {
  provider: 'mock',
  modelId: 'vendor-b-sync-tampered',
  credentialAlias: 'vendor-b',
  capabilities: ['text.generate'],
  parameters: TAMPER_PARAMETERS,
  rateLimit: null,
  providerOptions: {},
}

function option(page: Page, profileKey: string) {
  return page.locator(`[data-testid="model-profile-option"][data-profile-key="${profileKey}"]`)
}

export async function verifyMemberPage(
  page: Page,
  services: ModelWebServices,
  adminRequestCount: number,
): Promise<void> {
  await expect(page.getByTestId('model-settings-role')).toHaveAttribute('data-role', 'member')
  await expect(page.getByTestId('model-settings-role')).toContainText('成员')
  await expect(page.getByTestId('model-settings-permission')).toHaveAttribute('data-can-manage', 'false')
  await expect(page.getByTestId('model-settings-role-hint')).toBeVisible()
  await expect(page.getByTestId('model-admin-panel')).toHaveCount(0)
  await expect(page.getByTestId('model-profile-card')).toHaveCount(0)
  await expect(page.getByTestId('model-credentials')).toHaveCount(0)
  const authorized = option(page, 'chat-default')
  await expect(authorized).toHaveAttribute('data-available', 'true')
  await expect(authorized).toHaveAttribute('data-config-version', '3')
  await expect(authorized).toContainText('vendor-a-async-v1')
  const revoked = option(page, 'revoked-model')
  await expect(revoked).toHaveAttribute('data-available', 'false')
  await expect(revoked.getByTestId('model-profile-unavailable-revoked-model')).toContainText('模型授权已撤销')
  await expect(page.getByTestId('model-profile-radio-revoked-model')).toBeDisabled()
  expect(adminRequestCount).toBe(0)
  await modelWebScreenshot(page, '12-member-authorized-only.png')
}

export async function memberInvoke(page: Page): Promise<void> {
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
  await expectInvocationPinned(page, pending, 3, 'vendor-a-async-v1')
  await expectInvocationOutput(page, pending.invocationId, 'synthetic:vendor-a-async-v1:v3')
  await modelWebScreenshot(page, '13-member-invocation.png')
}

function overreachAuditLog(entries: LogEntry[], services: ModelWebServices): LogEntry | undefined {
  return entries.find(
    (entry) =>
      entry.event === 'models.audit' &&
      entry.action === 'models.profiles.update' &&
      entry.outcome === 'denied' &&
      entry.reason === 'role_forbidden' &&
      entry.userId === services.memberUserId &&
      typeof entry.traceId === 'string',
  )
}

async function assertOverreachAudit(services: ModelWebServices): Promise<void> {
  const logs = await waitForLogs(services, (entries) => overreachAuditLog(entries, services) !== undefined)
  const audit = overreachAuditLog(logs, services)
  expect(audit, '缺少越权拒绝审计日志').toBeTruthy()
  const traceId = stringField(audit!, 'traceId')
  expect(
    logs.some(
      (entry) =>
        entry.event === 'access.decision' &&
        entry.traceId === traceId &&
        entry.action === 'models.profiles.update' &&
        entry.outcome === 'denied' &&
        entry.reason === 'role_forbidden' &&
        entry.userId === services.memberUserId,
    ),
  ).toBe(true)
  const records = await waitForTrace(services, 'ic', traceId, (list) =>
    list.some(
      (record) =>
        record.action === 'http.request' &&
        record.outcome === 'error' &&
        record.errorCode === 'ROLE_FORBIDDEN' &&
        record.actorId === services.memberUserId,
    ),
  )
  const request = records.find((record) => record.action === 'http.request')
  expect(stringField(request!, 'resourceType')).toBe('http')
  expect(request?.traceId).toBe(traceId)
}

async function assertProfileUnchanged(services: ModelWebServices): Promise<void> {
  const url = `${services.apiBase}/v1/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/ic/models/admin/profiles/chat-default`
  const response = await fetch(url, { headers: { Cookie: services.ownerCookie } })
  expect(response.status).toBe(200)
  const payload = (await response.json()) as {
    profile?: {
      draft?: { modelId?: unknown }
      publishedVersion?: unknown
      enabled?: unknown
      authorization?: { state?: unknown }
    }
  }
  expect(payload.profile?.draft?.modelId).toBe('vendor-b-sync-v2')
  expect(payload.profile?.publishedVersion).toBe(3)
  expect(payload.profile?.enabled).toBe(true)
  expect(payload.profile?.authorization?.state).toBe('active')
}

export async function memberOverreachAndAudit(page: Page, services: ModelWebServices): Promise<void> {
  const result = await memberOverreachPut(page, services, TAMPER_CONFIG)
  expect(result.status).toBe(403)
  expect(result.body).toEqual({
    code: 'ROLE_FORBIDDEN',
    message: '当前角色无权执行该操作',
  })
  await assertOverreachAudit(services)
  await assertProfileUnchanged(services)
  await modelWebScreenshot(page, '14-member-overreach-denied.png')
}
