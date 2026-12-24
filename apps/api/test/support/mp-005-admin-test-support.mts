import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { modelsPath, type ModelHarness, type ModelScenario } from './mp-005-harness.mts'

export type AdminRateLimit = { maxRequests: number; windowMs: number }

export type AdminConfig = {
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string[]
  parameters: Record<string, unknown>
  rateLimit: AdminRateLimit | null
  providerOptions: Record<string, unknown>
}

export type AdminProfile = {
  profileKey: string
  purpose: string
  displayName: string
  draft: AdminConfig
  publishedVersion: number | null
  enabled: boolean
  authorization: { state: string; authorized: boolean; expiresAt: string | null }
  draftUpdatedBy: string
  draftUpdatedAt: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type AdminVersion = {
  version: number
  action: string
  sourceVersion: number | null
  purpose: string
  displayName: string
  config: AdminConfig
  changeSummary: string | null
  actorId: string
  createdAt: string
}

export type AdminCredential = {
  alias: string
  provider: string
  mode: string
  status: string
  keyId: string | null
  fingerprint: string
  createdBy: string
  updatedBy: string
  createdAt: string
  updatedAt: string
}

export type AdminProfileBody = { status: string; profile: AdminProfile }
export type AdminPublishBody = { status: string; profile: AdminProfile; version: AdminVersion }
export type AdminTraceRecord = {
  traceId: string
  category: string
  action: string
  outcome: string
  actorId: string | null
  resourceType: string | null
  resourceId: string | null
  resourceVersion: number | null
  errorCode: string | null
  resultSummary: Record<string, unknown> | null
}

export const PROFILE_KEYS = [
  'authorization',
  'createdAt',
  'createdBy',
  'displayName',
  'draft',
  'draftUpdatedAt',
  'draftUpdatedBy',
  'enabled',
  'profileKey',
  'publishedVersion',
  'purpose',
  'updatedAt',
]

export const VERSION_KEYS = [
  'action',
  'actorId',
  'changeSummary',
  'config',
  'createdAt',
  'displayName',
  'purpose',
  'sourceVersion',
  'version',
]

export const CREDENTIAL_KEYS = [
  'alias',
  'createdAt',
  'createdBy',
  'fingerprint',
  'keyId',
  'mode',
  'provider',
  'status',
  'updatedAt',
  'updatedBy',
]

export function adminPath(sc: ModelScenario, suffix: string): string {
  return modelsPath(sc, `/admin${suffix}`)
}

export function baseAdminConfig(overrides: Partial<AdminConfig> = {}): AdminConfig {
  return {
    provider: 'http',
    modelId: 'vendor-a-async-v1',
    credentialAlias: 'vendor-a',
    capabilities: ['text.generate'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
    },
    rateLimit: null,
    providerOptions: {},
    ...overrides,
  }
}

export function createBody(
  profileKey: string,
  purpose: string,
  config: AdminConfig,
  displayName?: string,
): Record<string, unknown> {
  return {
    profileKey,
    purpose,
    ...(displayName === undefined ? {} : { displayName }),
    config,
  }
}

function bodyOf<T>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, response.text)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = response.body as { status?: string }
  assert.equal(body.status, 'ok')
  return response.body as T
}

export function profileOf(response: ApiResponse, status = 200): AdminProfile {
  return bodyOf<AdminProfileBody>(response, status).profile
}

export function profilesOf(response: ApiResponse): AdminProfile[] {
  const body = bodyOf<{ profiles: AdminProfile[] }>(response, 200)
  assert.ok(Array.isArray(body.profiles))
  return body.profiles
}

export function publishOf(response: ApiResponse, status = 201): AdminPublishBody {
  return bodyOf<AdminPublishBody>(response, status)
}

export function versionsOf(response: ApiResponse): AdminVersion[] {
  const body = bodyOf<{ versions: AdminVersion[] }>(response, 200)
  assert.ok(Array.isArray(body.versions))
  return body.versions
}

export function credentialsOf(response: ApiResponse): AdminCredential[] {
  const body = bodyOf<{ credentials: AdminCredential[] }>(response, 200)
  assert.ok(Array.isArray(body.credentials))
  return body.credentials
}

export function assertNoLeak(response: ApiResponse, forbidden: readonly string[]): void {
  for (const text of [...forbidden, 'ownerNamespace', 'owner_namespace', 'synthetic-secret']) {
    assert.ok(!response.text.includes(text), `响应不得泄露 ${text}`)
  }
}

export function publishBody(changeSummary?: string | null): Record<string, unknown> {
  return changeSummary === undefined ? {} : { changeSummary }
}

export function rollbackBody(targetVersion: number, changeSummary?: string | null): Record<string, unknown> {
  return {
    targetVersion,
    ...(changeSummary === undefined ? {} : { changeSummary }),
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms))
}

function outputEntries(harness: ModelHarness): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = []
  for (const line of harness.output().split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        entries.push(parsed as Record<string, unknown>)
      }
    } catch {
      // 忽略非结构化输出行
    }
  }
  return entries
}

export async function waitForModelLogs(
  harness: ModelHarness,
  predicate: (entries: Record<string, unknown>[]) => boolean,
): Promise<Record<string, unknown>[]> {
  const deadline = Date.now() + 5_000
  let last: Record<string, unknown>[] = []
  while (Date.now() < deadline) {
    last = outputEntries(harness)
    if (predicate(last)) return last
    await delay(50)
  }
  throw new Error(`等待模型结构化日志超时: ${JSON.stringify(last.slice(-5))}`)
}

export async function waitForModelTrace(
  harness: ModelHarness,
  sc: ModelScenario,
  traceId: string,
  predicate: (records: AdminTraceRecord[]) => boolean,
): Promise<AdminTraceRecord[]> {
  const path = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/observability/traces/${traceId}`
  const deadline = Date.now() + 10_000
  let last: AdminTraceRecord[] = []
  while (Date.now() < deadline) {
    const response = await harness.request(path, { cookie: sc.group.account.cookie })
    if (response.status === 200) {
      last = (response.body as { records: AdminTraceRecord[] }).records
      if (predicate(last)) return last
    } else if (response.status !== 404) {
      throw new Error(`追踪查询失败: ${response.status} ${response.text}`)
    }
    await delay(100)
  }
  throw new Error(`等待模型审计记录超时 ${traceId}: ${JSON.stringify(last)}`)
}
