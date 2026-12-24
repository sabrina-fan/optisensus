import assert from 'node:assert/strict'
import { startModelHarness, type ModelHarness, type ModelScenario } from './mp-005-harness.mts'
import { baseAdminConfig, type AdminConfig } from './mp-005-admin-test-support.mts'
import { assertIdentityHeaders, assertServiceClaims, seedCredential } from './mp-005-test-support.mts'
import type { ApiResponse } from './identity-http-client.mts'

export const ADMIN_PROFILE_KEY = 'web-default'

export type AdminHttpContext = {
  harness: ModelHarness
  sc: ModelScenario
  ns: string
  ownerId: string
  configA: AdminConfig
  configB: AdminConfig
}

export function readAdminConfig(overrides: Partial<AdminConfig> = {}): AdminConfig {
  return baseAdminConfig({
    provider: 'http',
    modelId: 'vendor-a-async-v1',
    credentialAlias: 'vendor-a',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
      temperature: { type: 'number', required: false, min: 0, max: 2, default: 0.2 },
      maxTokens: { type: 'integer', required: false, min: 1, max: 200, default: 32 },
      style: { type: 'enum', required: false, enum: ['concise', 'detailed'], default: 'concise' },
      stream: { type: 'boolean', required: false, default: false },
    },
    rateLimit: { maxRequests: 20, windowMs: 60_000 },
    providerOptions: { async: true },
    ...overrides,
  })
}

export function configBOf(): AdminConfig {
  return readAdminConfig({
    provider: 'mock',
    modelId: 'vendor-b-sync-v2',
    credentialAlias: 'vendor-b',
    capabilities: ['text.generate', 'audio.transcribe'],
    parameters: {
      prompt: { type: 'string', required: true, maxLength: 100 },
      maxTokens: { type: 'integer', required: false, min: 1, max: 500, default: 64 },
    },
    rateLimit: null,
    providerOptions: {},
  })
}

export async function startAdminHttpContext(): Promise<AdminHttpContext> {
  const harness = await startModelHarness()
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const ownerId = sc.group.account.userId
  seedCredential(harness.simulator, ns, 'vendor-a')
  seedCredential(harness.simulator, ns, 'vendor-b', 'mock', 'mock')
  return { harness, sc, ns, ownerId, configA: readAdminConfig(), configB: configBOf() }
}

export function contextApi(
  ctx: AdminHttpContext,
  suffix: string,
  options: Parameters<ModelHarness['api']>[2] = {},
): Promise<ApiResponse> {
  return ctx.harness.api(ctx.sc, `/admin${suffix}`, options)
}

export function assertRecordedAdminRequest(
  ctx: AdminHttpContext,
  record: (typeof ctx.harness.simulator.requests)[number] | undefined,
  method: string,
  path: string,
  traceId: string,
): void {
  assert.ok(record, '缺少中台请求记录')
  if (record.method !== method) throw new Error('中台请求方法不匹配')
  if (record.path !== path) throw new Error('中台请求路径不匹配')
  if (record.traceHeader !== traceId) throw new Error('中台请求追踪号不匹配')
  assertServiceClaims(record, ctx.ns, ctx.ownerId, 'platform.probe model.admin')
  assertIdentityHeaders(record, ctx.ns, ctx.ownerId)
}

export async function closeAdminHttpContext(ctx: AdminHttpContext | undefined): Promise<void> {
  if (!ctx) return
  ctx.harness.simulator.setAdminExtra(undefined)
  await ctx.harness.close()
}
