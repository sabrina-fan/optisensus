import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { identityConfig } from './identity-http-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { SimRequestRecord } from './mp-005-simulator-types.mts'

export type ProfileView = {
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  capabilities: string[]
  configVersion: number
  parameters: Record<string, unknown>
  rateLimit: { maxRequests: number; windowMs: number } | null
  available: boolean
  unavailableReason: string | null
  authorization: { state: string; authorized: boolean; expiresAt: string | null }
}

export type CapabilityView = Pick<
  ProfileView,
  'profileKey' | 'available' | 'unavailableReason' | 'authorization' | 'rateLimit'
>

export type InvocationView = {
  invocationId: string
  status: string
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  credentialAlias: string
  parameters: Record<string, unknown>
  inputDigest: string
  providerRequestId: string | null
  cancelRequested: boolean
  output: unknown
  error: { code: string; retryable: boolean } | null
  usage: {
    inputTokens: number
    outputTokens: number
    totalTokens: number
    providerFeeMicros: number
  } | null
  stream: { complete: boolean; chunkCount: number } | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type SubmitBody = {
  purpose: string
  profileKey: string
  idempotencyKey: string
  parameters: Record<string, unknown>
  input: Record<string, unknown>
}

export type SubmitOverrides = {
  purpose?: string
  profileKey?: string
  parameters?: Record<string, unknown>
  input?: Record<string, unknown>
}

export function submitBody(key: string, overrides: SubmitOverrides = {}): SubmitBody {
  return {
    purpose: overrides.purpose ?? 'text.generate',
    profileKey: overrides.profileKey ?? 'chat-default',
    idempotencyKey: key,
    parameters: overrides.parameters ?? { prompt: '合成提示词' },
    input: overrides.input ?? { messages: [{ role: 'user', content: '合成输入' }] },
  }
}

export function capabilitiesOf(response: ApiResponse): ProfileView[] {
  assert.equal(response.status, 200, response.text)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = response.body as { status: string; profiles: ProfileView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.profiles))
  return body.profiles
}

export function profileOf(profiles: ProfileView[], profileKey: string): ProfileView {
  const found = profiles.find((item) => item.profileKey === profileKey)
  assert.ok(found, `缺少能力项 ${profileKey}`)
  return found
}

export function submitResultOf(
  response: ApiResponse,
  status: number,
): { invocation: InvocationView; replayed: boolean | undefined } {
  assert.equal(response.status, status, response.text)
  const body = response.body as {
    status: string
    replayed?: boolean
    invocation: InvocationView
  }
  assert.equal(body.status, 'ok')
  assert.ok(body.invocation)
  return { invocation: body.invocation, replayed: body.replayed }
}

export function invocationOf(response: ApiResponse, status: number): InvocationView {
  return submitResultOf(response, status).invocation
}

export function assertApiError(response: ApiResponse, status: number, code: string, message: string): void {
  assert.equal(response.status, status, response.text)
  assert.deepEqual(response.body, { code, message })
  assertNoInternalLeak(response, 'synthetic-secret')
}

export function assertNoInternalLeak(response: ApiResponse, forbidden: string): void {
  for (const text of [forbidden, 'ownerNamespace', 'owner_namespace', 'synthetic-secret']) {
    assert.ok(!response.text.includes(text), `响应不得泄露 ${text}`)
  }
}

export function assertServiceClaims(
  record: SimRequestRecord | undefined,
  ns: string,
  actorId: string,
  scope: string,
): void {
  assert.ok(record)
  assert.deepEqual(record.claims, {
    clientId: identityConfig.clientId,
    environment: 'test',
    tenantId: identityConfig.tenantId,
    ownerNamespace: ns,
    actorId,
    scope,
  })
}

export function assertIdentityHeaders(
  record: SimRequestRecord | undefined,
  ns: string,
  actorId: string,
): void {
  assert.ok(record)
  assert.deepEqual(record.headers, {
    tenantId: identityConfig.tenantId,
    namespace: ns,
    actorId,
  })
}

export function seedCredential(
  simulator: Mp005Simulator,
  ns: string,
  alias: string,
  provider = 'http',
  mode: 'mock' | 'encrypted' = 'encrypted',
): void {
  simulator.seedCredential(ns, {
    alias,
    provider,
    mode,
    secret: `synthetic-secret-${alias}`,
  })
}

export function seedChatDefaults(
  simulator: Mp005Simulator,
  ns: string,
  rateLimit: { maxRequests: number; windowMs: number } | null = null,
): void {
  seedCredential(simulator, ns, 'vendor-a')
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'chat-default',
    displayName: '合成对话模型',
    modelId: 'vendor-a-async-v1',
    provider: 'http',
    credentialAlias: 'vendor-a',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
    },
    rateLimit,
  })
}

export function assertTraceHeaderScope(
  response: ApiResponse,
  simulator: Mp005Simulator,
  traceHeader: string,
): void {
  assert.equal(response.headers.get('x-trace-id'), traceHeader)
  const record = simulator.requests.at(-1)
  assert.ok(record)
  assert.equal(record.traceHeader, traceHeader)
}
