import { expect, type Page } from '@playwright/test'
import { adminToken, privatePem, sessionSecret } from './identity-fixtures.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { pageText, type ModelTraffic } from './sh-004-models-web-flow.mts'

export async function assertNoSecretLeak(
  page: Page,
  traffic: ModelTraffic,
  services: NarrationWebServices,
): Promise<void> {
  await traffic.flush()
  const text = `${traffic.allText()}\n${await pageText(page)}`
  for (const forbidden of [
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
  ]) {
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
  }
  for (const request of traffic.requests) {
    expect(request.url).not.toContain('/v1/models/')
    expect(request.url).not.toContain('/invocations')
  }
}

export async function finishWebAudit(
  page: Page,
  traffic: ModelTraffic,
  services: NarrationWebServices,
  blocked: string[],
): Promise<void> {
  await traffic.flush()
  await assertNoSecretLeak(page, traffic, services)
  expect(traffic.adminRequests()).toEqual([])
  expect(blocked).toEqual([])
}
