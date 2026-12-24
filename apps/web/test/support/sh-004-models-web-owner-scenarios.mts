import { expect, type Page } from '@playwright/test'
import {
  createProfile,
  editProfile,
  openVersionHistory,
  profileCardLocator,
  publishProfile,
  revokeProfileAuthorization,
  rollbackProfile,
  toggleProfileEnabled,
  type ConfigFormSpec,
} from './sh-004-models-web-admin.mts'
import {
  numberField,
  stringField,
  waitForLogs,
  waitForTrace,
  type LogEntry,
} from './sh-004-models-web-audit.mts'
import { switchWorkbench } from './sh-004-models-web-flow.mts'
import {
  expectInvocationOutput,
  expectInvocationPinned,
  invocationItem,
  refreshInvocation,
  submitInvocation,
  type InvocationSnapshot,
} from './sh-004-models-web-member.mts'
import { modelWebScreenshot, type ModelWebServices } from './sh-004-models-web-services.mts'

const PARAMETERS_A = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
  temperature: { type: 'number', required: false, min: 0, max: 2, default: 0.2 },
  style: { type: 'enum', required: false, enum: ['concise', 'detailed'], default: 'concise' },
}

const PARAMETERS_B = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
  maxTokens: { type: 'integer', required: false, min: 1, max: 500, default: 64 },
}

const PARAMETERS_REVOKED = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
}

export const CONFIG_A: ConfigFormSpec = {
  provider: 'http',
  modelId: 'vendor-a-async-v1',
  credentialAlias: 'vendor-a',
  capabilities: 'text.generate, vision.analyze',
  rateLimitMax: '20',
  rateLimitWindow: '60000',
  providerOptions: JSON.stringify({ async: true }),
  parameters: JSON.stringify(PARAMETERS_A, null, 2),
}

export const CONFIG_B: ConfigFormSpec = {
  provider: 'mock',
  modelId: 'vendor-b-sync-v2',
  credentialAlias: 'vendor-b',
  capabilities: 'text.generate',
  providerOptions: '{}',
  parameters: JSON.stringify(PARAMETERS_B, null, 2),
}

export const CONFIG_REVOKED: ConfigFormSpec = {
  provider: 'mock',
  modelId: 'vendor-b-sync-revoked',
  credentialAlias: 'vendor-b',
  capabilities: 'text.generate',
  providerOptions: '{}',
  parameters: JSON.stringify(PARAMETERS_REVOKED, null, 2),
}

function card(page: Page, profileKey: string) {
  return profileCardLocator(page, profileKey)
}

function option(page: Page, profileKey: string) {
  return page.locator(`[data-testid="model-profile-option"][data-profile-key="${profileKey}"]`)
}

export function injectHiddenFields(services: ModelWebServices): void {
  services.simulator.setAdminExtra({
    profile: {
      secret: 'SYNTHETIC_SH004_SECRET_MARKER',
      token: 'SYNTHETIC_SH004_TOKEN_MARKER',
    },
    draft: {
      providerOptions: {
        apiKey: 'SYNTHETIC_SH004_API_KEY_MARKER',
        token: 'SYNTHETIC_SH004_TOKEN_MARKER',
        nested: { keep: 'safe-option', secret: 'SYNTHETIC_SH004_NESTED_SECRET' },
      },
    },
    credential: {
      secret: 'SYNTHETIC_SH004_SECRET_MARKER',
      apiKey: 'SYNTHETIC_SH004_API_KEY_MARKER',
    },
  })
}

export async function verifyWorkbenchSwitch(page: Page, services: ModelWebServices): Promise<void> {
  const rows = page.locator('[data-testid="model-credential-row"]')
  await expect(page.getByTestId('model-credentials')).toBeVisible()
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'vendor-a' })).toHaveCount(1)
  await expect(rows.filter({ hasText: 'vendor-b' })).toHaveCount(1)
  await switchWorkbench(page, 'cy')
  await expect(rows).toHaveCount(1)
  await expect(rows.filter({ hasText: 'vendor-cy' })).toHaveCount(1)
  await expect(rows.filter({ hasText: 'vendor-a' })).toHaveCount(0)
  await modelWebScreenshot(page, '01-settings-workbench-switch.png')
  await switchWorkbench(page, 'ic')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'vendor-cy' })).toHaveCount(0)
  expect(services.workspaceId).not.toBe('')
}

export async function createDefaultAndPublishV1(page: Page): Promise<void> {
  await createProfile(page, {
    profileKey: 'chat-default',
    purpose: 'text.generate',
    displayName: '合成网页默认模型',
    config: CONFIG_A,
  })
  const target = card(page, 'chat-default')
  await expect(target.getByTestId('model-config-summary-provider')).toHaveText('http')
  await expect(target.getByTestId('model-config-summary-model-id')).toContainText('vendor-a-async-v1')
  await expect(target.getByTestId('model-config-summary-credential')).toHaveText('vendor-a')
  await expect(target).toHaveAttribute('data-published-version', '')
  await expect(target).toContainText('safe-option')
  await expect(target.getByTestId('model-parameter-table')).toBeVisible()
  await modelWebScreenshot(page, '02-admin-created-profile.png')
  await publishProfile(page, 'chat-default', '初始版本')
  await expect(target).toHaveAttribute('data-published-version', '1')
  await expect(page.getByTestId('model-settings-notice')).toContainText('已发布 chat-default v1')
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '1')
  await expect(option(page, 'chat-default')).toHaveAttribute('data-available', 'true')
  await modelWebScreenshot(page, '03-admin-published-v1.png')
}

export async function invokeFirstTask(page: Page): Promise<InvocationSnapshot> {
  const task = await submitInvocation(page, {
    profileKey: 'chat-default',
    parameters: { prompt: '旧任务提示', temperature: '0.5', style: 'detailed' },
    inputText: '{"prompt":"旧任务"}',
  })
  expect(task.status).toBe('pending')
  expect(task.configVersion).toBe(1)
  expect(task.modelId).toBe('vendor-a-async-v1')
  expect(task.parameters).toMatchObject({
    prompt: '旧任务提示',
    temperature: 0.5,
    style: 'detailed',
  })
  await expectInvocationPinned(page, task, 1, 'vendor-a-async-v1')
  await expect(page.getByTestId('model-invocations-empty')).toHaveCount(0)
  await modelWebScreenshot(page, '04-invocation-v1-pending.png')
  return task
}

export async function editDraftAndPublishV2(page: Page): Promise<void> {
  await editProfile(page, 'chat-default', CONFIG_B)
  const target = card(page, 'chat-default')
  await expect(target.getByTestId('model-config-summary-provider')).toHaveText('mock')
  await expect(target.getByTestId('model-config-summary-model-id')).toContainText('vendor-b-sync-v2')
  await expect(target.getByTestId('model-config-summary-credential')).toHaveText('vendor-b')
  await expect(target).toHaveAttribute('data-published-version', '1')
  await expect(page.getByTestId('model-settings-notice')).toContainText('已保存草稿 chat-default')
  await publishProfile(page, 'chat-default', '切换到同步模型')
  await expect(target).toHaveAttribute('data-published-version', '2')
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '2')
  await modelWebScreenshot(page, '05-admin-published-v2.png')
}

export async function invokeSecondTask(page: Page): Promise<InvocationSnapshot> {
  const task = await submitInvocation(page, {
    profileKey: 'chat-default',
    parameters: { prompt: '新任务提示', maxTokens: '128' },
    inputText: '{"prompt":"新任务"}',
  })
  expect(task.status).toBe('succeeded')
  expect(task.configVersion).toBe(2)
  expect(task.modelId).toBe('vendor-b-sync-v2')
  expect(task.parameters).toMatchObject({ prompt: '新任务提示', maxTokens: 128 })
  await expectInvocationPinned(page, task, 2, 'vendor-b-sync-v2')
  await expectInvocationOutput(page, task.invocationId, 'synthetic:vendor-b-sync-v2:v2')
  await modelWebScreenshot(page, '06-invocation-v2-succeeded.png')
  return task
}

export async function verifyFirstTaskPinned(page: Page, task: InvocationSnapshot): Promise<void> {
  const refreshed = await refreshInvocation(page, task.invocationId)
  expect(refreshed.status).toBe('succeeded')
  expect(refreshed.configVersion).toBe(1)
  expect(refreshed.modelId).toBe('vendor-a-async-v1')
  await expectInvocationPinned(page, task, 1, 'vendor-a-async-v1')
  await expectInvocationOutput(page, task.invocationId, 'synthetic:vendor-a-async-v1:v1')
  await expect(invocationItem(page, task.invocationId)).not.toContainText('vendor-b-sync-v2')
  await modelWebScreenshot(page, '07-old-task-still-v1.png')
}

export async function rollbackToV1(page: Page): Promise<void> {
  await openVersionHistory(page, 'chat-default')
  const items = page.getByTestId('model-version-item')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toHaveAttribute('data-version', '2')
  await expect(items.nth(1)).toHaveAttribute('data-version', '1')
  await expect(items.nth(1)).toContainText('vendor-a-async-v1')
  await rollbackProfile(page, 'chat-default', 1, '回退到 v1 稳定模型')
  const target = card(page, 'chat-default')
  await expect(target).toHaveAttribute('data-published-version', '3')
  await expect(page.getByTestId('model-settings-notice')).toContainText('已回退 chat-default，生成 v3')
  await expect(items).toHaveCount(3)
  await expect(items.nth(0)).toHaveAttribute('data-version', '3')
  await expect(items.nth(0)).toHaveAttribute('data-action', 'rollback')
  await expect(items.nth(0)).toContainText('回退自 v1')
  await expect(items.nth(0)).toContainText('vendor-a-async-v1')
  await expect(target.getByTestId('model-config-summary-model-id')).toContainText('vendor-b-sync-v2')
  await expect(option(page, 'chat-default')).toHaveAttribute('data-config-version', '3')
  await modelWebScreenshot(page, '08-rollback-v3-versions.png')
}

export async function invokeThirdTaskAndVerify(page: Page, task2: InvocationSnapshot): Promise<void> {
  const task3 = await submitInvocation(page, {
    profileKey: 'chat-default',
    parameters: { prompt: '回退任务提示', temperature: '0.7', style: 'concise' },
    inputText: '{"prompt":"回退任务"}',
  })
  expect(task3.status).toBe('pending')
  expect(task3.configVersion).toBe(3)
  expect(task3.modelId).toBe('vendor-a-async-v1')
  await expectInvocationPinned(page, task3, 3, 'vendor-a-async-v1')
  await modelWebScreenshot(page, '09-invocation-v3-pending.png')
  const done = await refreshInvocation(page, task3.invocationId)
  expect(done.status).toBe('succeeded')
  expect(done.configVersion).toBe(3)
  expect(done.modelId).toBe('vendor-a-async-v1')
  await expectInvocationOutput(page, task3.invocationId, 'synthetic:vendor-a-async-v1:v3')
  await modelWebScreenshot(page, '10-invocation-v3-succeeded.png')
  await expectInvocationPinned(page, task2, 2, 'vendor-b-sync-v2')
  await expectInvocationOutput(page, task2.invocationId, 'synthetic:vendor-b-sync-v2:v2')
}

export async function configureRevokedProfile(page: Page): Promise<void> {
  await createProfile(page, {
    profileKey: 'revoked-model',
    purpose: 'text.generate',
    displayName: '合成撤销授权模型',
    config: CONFIG_REVOKED,
  })
  await publishProfile(page, 'revoked-model', '初始发布')
  const target = card(page, 'revoked-model')
  await expect(target).toHaveAttribute('data-published-version', '1')
  await expect(option(page, 'revoked-model')).toHaveAttribute('data-available', 'true')
  expect(await toggleProfileEnabled(page, 'revoked-model')).toBe(false)
  await expect(option(page, 'revoked-model')).toHaveAttribute('data-available', 'false')
  await expect(
    option(page, 'revoked-model').getByTestId('model-profile-unavailable-revoked-model'),
  ).toContainText('模型已停用')
  expect(await toggleProfileEnabled(page, 'revoked-model')).toBe(true)
  await expect(option(page, 'revoked-model')).toHaveAttribute('data-available', 'true')
  await revokeProfileAuthorization(page, 'revoked-model')
  await expect(target).toHaveAttribute('data-authorization', 'revoked')
  await expect(page.getByTestId('model-settings-notice')).toContainText('revoked-model 授权已撤销')
  await expect(option(page, 'revoked-model')).toHaveAttribute('data-available', 'false')
  await expect(
    option(page, 'revoked-model').getByTestId('model-profile-unavailable-revoked-model'),
  ).toContainText('模型授权已撤销')
  await expect(page.getByTestId('model-profile-radio-revoked-model')).toBeDisabled()
  const rows = page.locator('[data-testid="model-credential-row"]')
  await expect(rows).toHaveCount(2)
  await expect(page.getByTestId('model-credentials')).not.toContainText('synthetic-secret')
  await modelWebScreenshot(page, '11-admin-disabled-revoked.png')
}

const SUCCESS_AUDIT_ACTIONS = [
  { action: 'models.profiles.create', profileKey: 'chat-default' },
  { action: 'models.profiles.update', profileKey: 'chat-default' },
  { action: 'models.profiles.rollback', profileKey: 'chat-default' },
  { action: 'models.profiles.disable', profileKey: 'revoked-model' },
  { action: 'models.profiles.enable', profileKey: 'revoked-model' },
  { action: 'models.profiles.authorization', profileKey: 'revoked-model' },
] as const

function publishV1Log(entries: LogEntry[], services: ModelWebServices): LogEntry | undefined {
  return entries.find(
    (entry) =>
      entry.event === 'models.audit' &&
      entry.outcome === 'ok' &&
      entry.action === 'models.profiles.publish' &&
      entry.profileKey === 'chat-default' &&
      numberField(entry, 'version') === 1 &&
      entry.userId === services.ownerUserId,
  )
}

export async function assertOwnerAudit(services: ModelWebServices): Promise<void> {
  const logs = await waitForLogs(services, (entries) => publishV1Log(entries, services) !== undefined)
  const publish = publishV1Log(logs, services)
  expect(publish, '缺少发布 v1 审计日志').toBeTruthy()
  expect(stringField(publish!, 'modelId')).toBe('vendor-a-async-v1')
  expect(stringField(publish!, 'changeSummary')).toBe('初始版本')
  for (const expected of SUCCESS_AUDIT_ACTIONS) {
    const found = logs.some(
      (entry) =>
        entry.event === 'models.audit' &&
        entry.outcome === 'ok' &&
        entry.action === expected.action &&
        entry.profileKey === expected.profileKey,
    )
    expect(found, `缺少成功审计 ${expected.action}`).toBe(true)
  }
  const traceId = stringField(publish!, 'traceId')
  expect(traceId).not.toBe('')
  const records = await waitForTrace(services, 'ic', traceId, (list) =>
    list.some((record) => record.category === 'audit' && record.action === 'models.profiles.publish'),
  )
  const audit = records.find(
    (record) => record.category === 'audit' && record.action === 'models.profiles.publish',
  )
  expect(stringField(audit!, 'outcome')).toBe('ok')
  expect(stringField(audit!, 'actorId')).toBe(services.ownerUserId)
  expect(stringField(audit!, 'resourceType')).toBe('model_profile')
  expect(stringField(audit!, 'resourceId')).toBe('chat-default')
  expect(audit?.resourceVersion).toBe(1)
}
