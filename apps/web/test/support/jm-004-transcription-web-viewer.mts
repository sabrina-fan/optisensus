import { expect, type Page } from '@playwright/test'
import { adminToken, privatePem, sessionSecret } from './identity-fixtures.mts'
import { waitNarrationPage } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { TEN_SECOND_ORIGINAL } from './jm-004-transcription-web-flow.mts'
import { clickAndAwait, pageText, type ModelTraffic } from './sh-004-models-web-flow.mts'

export async function openViewerNarration(page: Page, services: NarrationWebServices): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, false)
}

export async function assertViewerReadonly(
  page: Page,
  services: NarrationWebServices,
  traffic: ModelTraffic,
): Promise<void> {
  await expect(page.getByTestId('transcription-readonly')).toBeVisible()
  await expect(page.getByTestId('narration-transcription')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('transcription-file-input')).toBeDisabled()
  await expect(page.getByTestId('transcription-model-select')).toBeDisabled()
  await expect(page.getByTestId('transcription-keywords-input')).toBeDisabled()
  await expect(page.getByTestId('transcription-start-button')).toBeDisabled()
  await expect(page.getByTestId('transcription-punctuation-preview')).toBeDisabled()
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('transcription-player')).toHaveCount(0)
  await expect(page.getByTestId('transcription-player-empty')).toContainText('只读成员可查看转写文本')
  await expect(page.getByTestId('transcription-listen-0')).toBeDisabled()
  await expect(page.getByTestId('transcription-listen-1')).toBeDisabled()
  await expect(page.getByTestId('narration-task-name')).toBeDisabled()
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  const grants = traffic.requests.filter((request) => new URL(request.url).pathname.endsWith('/read-grants'))
  expect(grants).toEqual([])
}

export async function assertNoSecretLeak(
  page: Page,
  traffic: ModelTraffic,
  services: NarrationWebServices,
): Promise<void> {
  await traffic.flush()
  const secrets = [
    'PRIVATE KEY',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    adminToken,
    sessionSecret,
    services.ownerCookie,
    services.viewerCookie,
    'synthetic-secret-jm-speech',
    'synthetic-secret-jm-vendor-web',
    'synthetic-secret-jm-seedance',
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
    'synthetic-secret-jm-speech',
    'synthetic-secret-jm-vendor-web',
    'synthetic-secret-jm-seedance',
    'SYNTHETIC_JM_CAPABILITY_SECRET',
    'SYNTHETIC_JM_API_KEY_MARKER',
    'SYNTHETIC_JM_TOKEN_MARKER',
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    sessionSecret,
  ]) {
    expect(output, 'API 输出不得包含密钥').not.toContain(forbidden)
  }
  expect(traffic.adminRequests()).toEqual([])
  for (const request of services.simulator.requests) {
    expect(request.path).not.toContain('/admin/')
    expect(request.path).not.toContain('/invocations')
  }
}
