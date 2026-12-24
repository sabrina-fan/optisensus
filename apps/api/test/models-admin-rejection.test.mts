import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  assertNoLeak,
  baseAdminConfig,
  createBody,
  waitForModelLogs,
  waitForModelTrace,
  type AdminConfig,
} from './support/mp-005-admin-test-support.mts'
import { assertApiError, seedChatDefaults } from './support/mp-005-test-support.mts'
import { invalidInputBody } from './support/permissions-http-flow.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string
let ownerId: string

function adminApi(suffix: string, options: Parameters<ModelHarness['api']>[2] = {}) {
  return harness.api(sc, `/admin${suffix}`, options)
}

function configOf(overrides: Partial<AdminConfig> = {}): AdminConfig {
  return baseAdminConfig(overrides)
}

function withoutKey<T extends Record<string, unknown>>(record: T, key: string): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...record }
  delete copy[key]
  return copy
}

function invalidParameters(): unknown[] {
  return [
    [],
    { 'bad name': { type: 'string' } },
    { prompt: { type: 'text' } },
    { prompt: { type: 'string', min: 1 } },
    { prompt: { type: 'string', minLength: 5, maxLength: 2 } },
    { prompt: { type: 'string', minLength: -1 } },
    { prompt: { type: 'integer', min: 1.5 } },
    { prompt: { type: 'number', default: 'x' } },
    { prompt: { type: 'enum' } },
    { prompt: { type: 'enum', enum: [] } },
    { prompt: { type: 'enum', enum: ['a', 'a'] } },
    { prompt: { type: 'string', required: 'yes' } },
    { prompt: { type: 'string', unknown: true } },
    Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`p${index}`, { type: 'boolean' }])),
  ]
}

function invalidRateLimits(): unknown[] {
  return [
    { maxRequests: 0, windowMs: 1000 },
    { maxRequests: 100_001, windowMs: 1000 },
    { maxRequests: 1.5, windowMs: 1000 },
    { maxRequests: 1, windowMs: 999 },
    { maxRequests: 1, windowMs: 3_600_001 },
    { maxRequests: 1, windowMs: 1000, extra: 1 },
    'none',
  ]
}

function invalidOptions(): unknown[] {
  return [
    [],
    { apiKey: 'synthetic-secret-injected' },
    { nested: { token: 'synthetic-secret-injected' } },
    { password: 'synthetic-secret-injected' },
    Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`k${index}`, index])),
  ]
}

function invalidConfigs(): unknown[] {
  const cfg = configOf()
  const base: unknown[] = [
    null,
    [],
    'x',
    { ...cfg, extra: 1 },
    withoutKey(cfg, 'provider'),
    withoutKey(cfg, 'modelId'),
    withoutKey(cfg, 'credentialAlias'),
    withoutKey(cfg, 'capabilities'),
    withoutKey(cfg, 'parameters'),
    { ...cfg, provider: 'HTTP' },
    { ...cfg, modelId: 'bad model' },
    { ...cfg, credentialAlias: 'bad alias' },
    { ...cfg, capabilities: [] },
    { ...cfg, capabilities: ['text.generate', 'text.generate'] },
    { ...cfg, capabilities: ['bad capability'] },
    {
      ...cfg,
      capabilities: Array.from({ length: 33 }, (_, index) => `cap.${index}`),
    },
  ]
  return [
    ...base,
    ...invalidParameters().map((parameters) => ({ ...cfg, parameters })),
    ...invalidRateLimits().map((rateLimit) => ({ ...cfg, rateLimit })),
    ...invalidOptions().map((providerOptions) => ({ ...cfg, providerOptions })),
  ]
}

function invalidCreateBodies(): unknown[] {
  const cfg = configOf()
  const valid = createBody('invalid-profile', 'text.generate', cfg)
  const bodies: unknown[] = [
    null,
    [],
    'x',
    {},
    { profileKey: 'invalid-profile', purpose: 'text.generate' },
    { ...valid, secret: 'synthetic-secret-injected' },
    { ...valid, profileKey: 'bad key' },
    { ...valid, profileKey: 'x'.repeat(129) },
    { ...valid, purpose: 'Text Generate' },
    { ...valid, purpose: '' },
    { ...valid, displayName: '' },
    { ...valid, displayName: 'x'.repeat(101) },
    { ...valid, displayName: 'line\nbreak' },
    { ...valid, displayName: 123 },
  ]
  for (const config of invalidConfigs()) {
    bodies.push({ profileKey: 'invalid-profile', purpose: 'text.generate', config })
  }
  return bodies
}

function assertLocalInvalid(response: ApiResponse, requestsBefore: number): void {
  assert.equal(response.status, 400, response.text)
  assert.deepEqual(response.body, invalidInputBody)
  assertNoLeak(response, [ns])
  assert.equal(harness.simulator.requests.length, requestsBefore)
}

type AdminOptions = Parameters<ModelHarness['api']>[2]

async function assertInvalidBodies(
  suffix: string,
  method: 'POST' | 'PUT',
  bodies: readonly unknown[],
  requestsBefore: number,
): Promise<void> {
  for (const body of bodies) {
    const options = { method, body } as AdminOptions
    assertLocalInvalid(await adminApi(suffix, options), requestsBefore)
  }
}

async function assertInvalidDraftWrites(requestsBefore: number): Promise<void> {
  const cfg = configOf()
  await assertInvalidBodies('/profiles', 'POST', invalidCreateBodies(), requestsBefore)
  const updateBodies: unknown[] = [
    null,
    [],
    {},
    { config: cfg, extra: true },
    { config: null },
    { config: [] },
    { config: withoutKey(cfg, 'provider') },
    { config: { ...cfg, providerOptions: { secret: 'synthetic-secret-injected' } } },
    { config: { ...cfg, rateLimit: { maxRequests: 0, windowMs: 1000 } } },
  ]
  await assertInvalidBodies('/profiles/chat-default', 'PUT', updateBodies, requestsBefore)
  await assertInvalidBodies(
    '/profiles/chat-default/publish',
    'POST',
    [
      [],
      'x',
      { changeSummary: 123 },
      { changeSummary: 'x'.repeat(501) },
      { changeSummary: 'line\nbreak' },
      { extra: true },
    ],
    requestsBefore,
  )
  await assertInvalidBodies(
    '/profiles/chat-default/rollback',
    'POST',
    [
      null,
      [],
      {},
      { targetVersion: 0 },
      { targetVersion: -1 },
      { targetVersion: 1.5 },
      { targetVersion: '1' },
      { targetVersion: 1, extra: true },
      { targetVersion: 1, changeSummary: 'x'.repeat(501) },
    ],
    requestsBefore,
  )
}

async function assertInvalidAccessWrites(requestsBefore: number): Promise<void> {
  await assertInvalidBodies(
    '/profiles/chat-default/authorization',
    'POST',
    [
      {},
      [],
      { state: 'ACTIVE' },
      { state: 'active', extra: true },
      { state: 'revoked', expiresAt: '2030-01-01T00:00:00Z' },
      { state: 'active', expiresAt: '2030-01-01' },
      { state: 'active', expiresAt: 123 },
      { state: 'active', expiresAt: '2026-13-01T00:00:00Z' },
    ],
    requestsBefore,
  )
  for (const action of ['enable', 'disable']) {
    await assertInvalidBodies(
      `/profiles/chat-default/${action}`,
      'POST',
      [{ reason: 'tamper' }, [], 'x'],
      requestsBefore,
    )
  }
  for (const suffix of [
    '/profiles?unknown=1',
    '/profiles?purpose=',
    '/profiles?purpose=Text%20Generate',
    '/profiles?purpose=text.generate&extra=1',
    '/profiles/bad%20key',
    '/profiles/bad%21key',
  ]) {
    assertLocalInvalid(await adminApi(suffix), requestsBefore)
  }
}

async function assertInvalidAudit(trace: string): Promise<void> {
  const logs = await waitForModelLogs(harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === trace &&
        entry.event === 'models.audit' &&
        entry.action === 'models.profiles.create' &&
        entry.outcome === 'denied' &&
        entry.reason === 'invalid_input',
    ),
  )
  assert.ok(
    logs.some(
      (entry) =>
        entry.traceId === trace &&
        entry.event === 'access.decision' &&
        entry.outcome === 'denied' &&
        entry.reason === 'invalid_input',
    ),
  )
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  ownerId = sc.group.account.userId
  seedChatDefaults(harness.simulator, ns)
})

after(async () => {
  await harness?.close()
})

test('SH-004 非法创建、改稿、发布、回退、授权与启停请求在入口被拒绝且留审计', async () => {
  const requestsBefore = harness.simulator.requests.length
  const cfg = configOf()
  await assertInvalidDraftWrites(requestsBefore)
  await assertInvalidAccessWrites(requestsBefore)
  const trace = 'trace-sh004-invalid-01'
  assertLocalInvalid(
    await adminApi('/profiles', {
      method: 'POST',
      body: { ...createBody('invalid-profile', 'text.generate', cfg), secret: 'x' },
      headers: { 'x-trace-id': trace },
    }),
    requestsBefore,
  )
  await assertInvalidAudit(trace)
  const ok = await adminApi('/profiles/chat-default')
  assert.equal(ok.status, 200, ok.text)
})

test('SH-004 中台配置校验失败映射为错误并写入拒绝日志与错误记录', async () => {
  const requestsBefore = harness.simulator.requests.length
  harness.simulator.failNext(400, 'MODEL_CONFIG_INVALID')
  const trace = 'trace-sh004-platform-invalid-01'
  const response = await adminApi('/profiles', {
    method: 'POST',
    body: createBody('reject-config', 'text.generate', configOf()),
    headers: { 'x-trace-id': trace },
  })
  assertApiError(response, 400, 'MODEL_CONFIG_INVALID', '模型配置不合法')
  assertNoLeak(response, [ns])
  assert.equal(harness.simulator.requests.length, requestsBefore + 1)
  const logs = await waitForModelLogs(harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === trace &&
        entry.event === 'models.audit' &&
        entry.action === 'models.profiles.create' &&
        entry.outcome === 'denied' &&
        entry.code === 'MODEL_CONFIG_INVALID',
    ),
  )
  assert.ok(
    logs.some(
      (entry) => entry.traceId === trace && entry.event === 'access.decision' && entry.outcome === 'denied',
    ),
  )
  const records = await waitForModelTrace(harness, sc, trace, (rows) =>
    rows.some((row) => row.category === 'error' && row.action === 'models.profiles.create'),
  )
  const error = records.find((row) => row.category === 'error' && row.action === 'models.profiles.create')
  assert.equal(error?.outcome, 'error')
  assert.equal(error?.errorCode, 'MODEL_CONFIG_INVALID')
  assert.equal(error?.actorId, ownerId)
  assert.equal(error?.resourceType, 'model_profile')
  assert.equal(error?.resourceId, 'reject-config')
})

test('SH-004 回退不存在的版本与中台异常响应返回明确错误且保留错误审计', async () => {
  const traceVersion = 'trace-sh004-rollback-missing-01'
  const missingVersion = await adminApi('/profiles/chat-default/rollback', {
    method: 'POST',
    body: { targetVersion: 99 },
    headers: { 'x-trace-id': traceVersion },
  })
  assertApiError(missingVersion, 404, 'MODEL_VERSION_NOT_FOUND', '模型版本不存在')
  assertNoLeak(missingVersion, [ns])
  const versionRecords = await waitForModelTrace(harness, sc, traceVersion, (rows) =>
    rows.some((row) => row.category === 'error' && row.action === 'models.profiles.rollback'),
  )
  const versionError = versionRecords.find(
    (row) => row.category === 'error' && row.action === 'models.profiles.rollback',
  )
  assert.equal(versionError?.errorCode, 'MODEL_VERSION_NOT_FOUND')
  assert.equal(versionError?.resourceId, 'chat-default')

  const missingProfile = await adminApi('/profiles/missing-model')
  assertApiError(missingProfile, 404, 'MODEL_PROFILE_NOT_FOUND', '模型配置不存在')
  assertNoLeak(missingProfile, [ns])

  harness.simulator.overrideNext(200, { profile: { unexpected: true } })
  const traceInvalid = 'trace-sh004-invalid-response-01'
  const invalidResponse = await adminApi('/profiles', {
    method: 'POST',
    body: createBody('invalid-response', 'text.generate', configOf()),
    headers: { 'x-trace-id': traceInvalid },
  })
  assertApiError(invalidResponse, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  assertNoLeak(invalidResponse, [ns])
  const invalidRecords = await waitForModelTrace(harness, sc, traceInvalid, (rows) =>
    rows.some((row) => row.category === 'error' && row.action === 'models.profiles.create'),
  )
  const invalidError = invalidRecords.find(
    (row) => row.category === 'error' && row.action === 'models.profiles.create',
  )
  assert.equal(invalidError?.errorCode, 'PLATFORM_RESPONSE_INVALID')
  const logs = await waitForModelLogs(harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === traceInvalid &&
        entry.event === 'models.audit' &&
        entry.code === 'PLATFORM_RESPONSE_INVALID',
    ),
  )
  assert.ok(logs.length > 0)
})
