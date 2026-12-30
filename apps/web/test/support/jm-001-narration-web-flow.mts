import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import { expect, type Page } from '@playwright/test'
import { adminToken, privatePem, sessionSecret } from './identity-fixtures.mts'
import { narrationWebScreenshot, type NarrationWebServices } from './jm-001-narration-web-services.mts'
import { clickAndAwait, pageText, recordTraffic, type ModelTraffic } from './sh-004-models-web-flow.mts'

export type NarrationTraffic = ModelTraffic

export function recordNarrationTraffic(page: Page): NarrationTraffic {
  return recordTraffic(page)
}

export async function loginNarration(
  page: Page,
  services: NarrationWebServices,
  email = services.email,
): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, services.password)
  if (email === services.viewerEmail) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function waitNarrationPage(
  page: Page,
  services: NarrationWebServices,
  canWrite: boolean,
): Promise<void> {
  const container = page.getByTestId('narration-page')
  await expect(container).toBeVisible()
  await expect(container).toHaveAttribute('data-workspace-id', services.workspaceId)
  await expect(container).toHaveAttribute('data-project-id', services.projectId)
  await expect(container).toHaveAttribute('data-can-write', String(canWrite))
  await expect(page.getByTestId('narration-models-panel')).toBeVisible()
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
}

export async function openNarrationFromDetail(page: Page, services: NarrationWebServices): Promise<void> {
  await page.goto(`${services.webBase}/workbench/jm?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  const link = page.getByTestId('detail-jm-narration-link')
  await expect(link).toHaveAttribute(
    'href',
    `/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
  )
  await narrationWebScreenshot(page, '00-workbench-detail-entry.png')
  await link.click()
  await waitNarrationPage(page, services, true)
}

function modelCard(page: Page, profileKey: string) {
  return page.locator(`[data-testid="narration-model-card"][data-profile-key="${profileKey}"]`)
}

export async function assertModelsAndBudget(page: Page): Promise<void> {
  const cards = page.getByTestId('narration-model-card')
  await expect(cards).toHaveCount(4)
  await expect(page.getByTestId('narration-model-list')).not.toContainText('text-other')
  await expect(modelCard(page, 'video-primary')).toHaveAttribute('data-available', 'true')
  await expect(modelCard(page, 'video-primary')).toHaveAttribute('data-config-version', '1')
  await expect(modelCard(page, 'video-revoked')).toHaveAttribute('data-authorization-state', 'revoked')
  await expect(modelCard(page, 'video-revoked')).toHaveAttribute('data-available', 'false')
  await expect(page.getByTestId('narration-model-status-video-revoked')).toContainText('模型授权已撤销')
  await expect(page.getByTestId('narration-model-status-video-disabled')).toContainText('模型已停用')
  await expect(page.getByTestId('narration-model-status-video-expired')).toContainText('模型授权已过期')
  await expect(page.getByTestId('narration-budget-account')).toHaveCount(2)
  const budget = page.getByTestId('narration-budget')
  const accounts = budget.getByTestId('narration-budget-account')
  await expect(accounts.getByText('总额 5.000000 元', { exact: true })).toHaveCount(1)
  await expect(accounts.getByText('总额 120,000', { exact: true })).toHaveCount(1)
  await expect(accounts.getByText('供应商费用（人民币元）', { exact: true })).toHaveCount(1)
  await expect(accounts.getByText('算力（毫秒）', { exact: true })).toHaveCount(1)
  await expect(budget).not.toContainText('5.120000 元')
  const totals = budget.getByTestId('budget-unit-total')
  await expect(totals).toHaveCount(2)
  await expect(totals.filter({ hasText: '供应商费用（人民币元）' }).locator('dd')).toHaveText([
    '5.000000 元',
    '0.000000 元',
    '0.000000 元',
    '0.000000 元',
    '5.000000 元',
  ])
  await expect(totals.filter({ hasText: '算力（毫秒）' }).locator('dd')).toHaveText([
    '120,000',
    '0',
    '0',
    '0',
    '120,000',
  ])
}

export async function expectNotice(page: Page, tone: 'ok' | 'error', fragment: string): Promise<void> {
  const notice = page.getByTestId('narration-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toHaveAttribute('data-tone', tone)
  await expect(notice).toContainText(fragment)
}

async function expectDraftFields(
  page: Page,
  expected: { name: string; script: string; scene: string; speed: string; budget: string },
): Promise<void> {
  await expect(page.getByTestId('narration-task-name')).toHaveValue(expected.name)
  await expect(page.getByTestId('narration-task-script')).toHaveValue(expected.script)
  await expect(page.getByTestId('narration-task-scene')).toHaveValue(expected.scene)
  await expect(page.getByTestId('narration-task-speed')).toHaveValue(expected.speed)
  await expect(page.getByTestId('narration-task-budget')).toHaveValue(expected.budget)
}

const DRAFT = {
  name: '合成口播任务一',
  script: '合成口播文案第一版',
  scene: '合成口播场景第一版',
  speed: '1.5',
  budget: '320',
}

export async function createDraft(page: Page): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  await expectDraftFields(page, { name: '', script: '', scene: '', speed: '6.3', budget: '100' })
  await page.getByTestId('narration-task-name').fill(DRAFT.name)
  await page.getByTestId('narration-task-script').fill(DRAFT.script)
  await page.getByTestId('narration-task-scene').fill(DRAFT.scene)
  await page.getByTestId('narration-task-speed').fill(DRAFT.speed)
  await page.getByTestId('narration-task-budget').fill(DRAFT.budget)
  await page.getByTestId('narration-model-select').selectOption('video-primary')
  await page.getByTestId('model-param-prompt').fill('合成口播提示')
  await page.getByTestId('model-param-duration').fill('12')
  await page.getByTestId('model-param-ratio').selectOption('480p')
  await page.getByTestId('model-param-seed').fill('0.5')
  await page.getByTestId('model-param-muted').check()
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  const item = page.getByTestId('narration-task-item').first()
  await expect(item).toHaveAttribute('data-version', '1')
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await expect(page.getByTestId('narration-task-media')).toContainText('尚未套用人物与音色')
  return taskId!
}

export async function assertGenerateBlockedWithoutMaterial(page: Page): Promise<void> {
  await clickAndAwait(page, page.getByTestId('narration-task-generate'), 'POST', '/generate', 409)
  await expectNotice(page, 'error', '请先套用包含人物和音色的授权素材库')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expectDraftFields(page, DRAFT)
}

export async function applyExpiredThenAuthorized(page: Page, services: NarrationWebServices): Promise<void> {
  await page.getByTestId('narration-library-select').selectOption(services.expiredLibraryId)
  await clickAndAwait(page, page.getByTestId('narration-apply-library'), 'POST', '/apply-library', 403)
  await expectNotice(page, 'error', '素材授权已过期')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expectDraftFields(page, DRAFT)
  await expect(page.getByTestId('narration-task-library')).toContainText('未套用')
  await page.getByTestId('narration-library-select').selectOption(services.authorizedLibraryId)
  await clickAndAwait(page, page.getByTestId('narration-apply-library'), 'POST', '/apply-library', 200)
  await expectNotice(page, 'ok', '已套用人物与音色（v2）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expect(page.getByTestId('narration-task-library')).toContainText(services.authorizedLibraryName)
  const media = page.getByTestId('narration-task-media')
  await expect(media).toContainText('人物参考.mp4')
  await expect(media).toContainText('音色参考.mp3')
  await expect(page.getByTestId('narration-task-item').first()).toHaveAttribute('data-version', '2')
}

const REVISED = {
  name: '合成口播任务一（修订）',
  script: '合成口播文案第二版',
  scene: '合成口播场景第二版',
  speed: '2',
  budget: '450',
}

export async function editAndSave(page: Page, taskId: string): Promise<void> {
  await page.getByTestId('narration-task-name').fill(REVISED.name)
  await page.getByTestId('narration-task-script').fill(REVISED.script)
  await page.getByTestId('narration-task-scene').fill(REVISED.scene)
  await page.getByTestId('narration-task-speed').fill(REVISED.speed)
  await page.getByTestId('narration-task-budget').fill(REVISED.budget)
  await page.getByTestId('model-param-prompt').fill('修订提示')
  await page.getByTestId('model-param-duration').fill('20')
  await page.getByTestId('model-param-ratio').selectOption('720p')
  await page.getByTestId('model-param-muted').uncheck()
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'PUT', `/jm/tasks/${taskId}`, 200)
  await expectNotice(page, 'ok', '草稿已保存（v3）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('narration-task-item').first()).toHaveAttribute('data-version', '3')
}

export async function reloadAndReopen(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await waitNarrationPage(page, services, true)
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
  await expect(item).toHaveAttribute('data-version', '3')
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await expectNotice(page, 'ok', '已打开口播任务（v3）')
  await expectDraftFields(page, REVISED)
  await expect(page.getByTestId('narration-model-select')).toHaveValue('video-primary')
  await expect(page.getByTestId('model-param-prompt')).toHaveValue('修订提示')
  await expect(page.getByTestId('model-param-duration')).toHaveValue('20')
  await expect(page.getByTestId('model-param-ratio')).toHaveValue('720p')
  await expect(page.getByTestId('model-param-muted')).not.toBeChecked()
  await expect(page.getByTestId('narration-task-library')).toContainText(services.authorizedLibraryName)
  await expect(page.getByTestId('narration-task-media')).toContainText('人物参考.mp4')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
}

export async function revokeModelAndBlock(page: Page, services: NarrationWebServices): Promise<void> {
  services.simulator.setAuthorization(services.namespace, 'video-primary', 'revoked', null)
  await clickAndAwait(page, page.getByTestId('narration-models-refresh'), 'GET', '/jm/models', 200)
  const primary = modelCard(page, 'video-primary')
  await expect(primary).toHaveAttribute('data-available', 'false')
  await expect(primary).toHaveAttribute('data-authorization-state', 'revoked')
  await expect(page.getByTestId('narration-model-status-video-primary')).toContainText('模型授权已撤销')
  await expect(page.getByTestId('narration-selected-model-warning')).toContainText('模型授权已撤销')
  await clickAndAwait(page, page.getByTestId('narration-task-generate'), 'POST', '/generate', 403)
  await expectNotice(page, 'error', '模型授权已撤销')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expectDraftFields(page, REVISED)
  await expect(page.getByTestId('narration-task-item').first()).toHaveAttribute('data-version', '3')
}

export async function restoreModelAndCheckReady(page: Page, services: NarrationWebServices): Promise<void> {
  services.simulator.setAuthorization(services.namespace, 'video-primary', 'active', null)
  await clickAndAwait(page, page.getByTestId('narration-models-refresh'), 'GET', '/jm/models', 200)
  const primary = modelCard(page, 'video-primary')
  await expect(primary).toHaveAttribute('data-available', 'true')
  await expect(page.getByTestId('narration-selected-model-warning')).toHaveCount(0)
  await clickAndAwait(page, page.getByTestId('narration-task-generate'), 'POST', '/generate', 200)
  await expectNotice(page, 'ok', '生成前检查通过')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
}

export async function assertNoSecretLeak(
  page: Page,
  traffic: NarrationTraffic,
  services: NarrationWebServices,
  expectedOperations = 0,
): Promise<void> {
  await traffic.flush()
  const secrets = [
    'PRIVATE KEY',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    adminToken,
    sessionSecret,
    services.ownerCookie,
    services.viewerCookie,
    'synthetic-secret-jm-vendor-web',
    'SYNTHETIC_JM_CAPABILITY_SECRET',
    'SYNTHETIC_JM_API_KEY_MARKER',
    'SYNTHETIC_JM_TOKEN_MARKER',
  ]
  const text = `${traffic.allText()}\n${await pageText(page)}`
  for (const forbidden of secrets) {
    expect(text, '页面与网络响应不得包含密钥或注入隐藏字段').not.toContain(forbidden)
  }
  const jmResponses = traffic.responses
    .filter((response) => response.url.includes('/jm/'))
    .map((response) => response.body)
    .join('\n')
  for (const hidden of [
    services.namespace,
    services.ownerUserId,
    services.viewerUserId,
    'ownerNamespace',
    'credentialAlias',
  ]) {
    expect(jmResponses, 'JM 接口响应不得泄露内部字段').not.toContain(hidden)
  }
  const output = services.apiOutput()
  for (const forbidden of [
    'synthetic-secret-jm-vendor-web',
    'SYNTHETIC_JM_CAPABILITY_SECRET',
    'SYNTHETIC_JM_API_KEY_MARKER',
    'SYNTHETIC_JM_TOKEN_MARKER',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    sessionSecret,
  ]) {
    expect(output, 'API 输出不得包含密钥').not.toContain(forbidden)
  }
  assertPlatformRequestsSafe(traffic, services, expectedOperations)
}

function assertPlatformRequestsSafe(
  traffic: NarrationTraffic,
  services: NarrationWebServices,
  expectedOperations: number,
): void {
  expect(traffic.adminRequests()).toEqual([])
  expect(services.simulator.operations).toHaveLength(expectedOperations)
  const invocations = services.simulator.requests.filter((request) => request.path.includes('/invocations'))
  expect(invocations).toHaveLength(expectedOperations)
  for (const request of invocations) {
    expect(request.method).toBe('POST')
    expect(request.path).toBe('/v1/models/invocations')
  }
  for (const request of services.simulator.requests) {
    expect(request.path).not.toContain('/admin/')
  }
}

export async function verifyViewerReadonly(
  page: Page,
  services: NarrationWebServices,
  traffic: NarrationTraffic,
): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, false)
  await expect(page.getByTestId('narration-readonly-note')).toBeVisible()
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByRole('heading', { name: '选择任务查看作品' })).toBeVisible()
  const actions = ['narration-task-save', 'narration-task-generate', 'narration-apply-library']
  for (const action of actions) await expect(page.getByTestId(action)).toHaveCount(0)
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await expect(page.getByTestId('narration-task-name')).toBeDisabled()
  await expect(page.getByTestId('narration-task-name')).toHaveValue(REVISED.name)
  for (const action of actions) await expect(page.getByTestId(action)).toBeDisabled()
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
}
