import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import type { RuntimeManifest, RuntimeSecrets } from '../../../../tools/dev/integration/runtime-files.mts'
import { signServiceToken } from '../../../../tools/dev/integration/jwt.mts'
import { FULL_SERVICE_SCOPE } from '../../../../tools/dev/integration/identity-token.mts'

type AdminResponse = { status: number; body: Record<string, unknown>; text: string }

export type ModelAdminClient = {
  publicPem: string
  request: (method: string, path: string, body?: unknown) => Promise<AdminResponse>
}

export type PlatformClients = {
  platformVersion: (
    versionId: string,
    ownerNamespace: string,
    actorId: string,
  ) => Promise<Record<string, unknown>>
  platformInvocation: (
    invocationId: string,
    ownerNamespace: string,
    actorId: string,
  ) => Promise<Record<string, unknown>>
}

type ModelProfile = {
  profileKey: string
  purpose: string
  modelId: string
  generation?: Record<string, unknown>
  parameters: Record<string, unknown>
}

type PlatformRecord = { body: Record<string, unknown>; text: string }

function parseAdminBody(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

export function createModelAdminClient(input: {
  tlsProxyBase: string
  manifest: RuntimeManifest
}): ModelAdminClient {
  const keys = generateKeyPairSync('ed25519')
  const publicPem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const privateKeyPem = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  return {
    publicPem,
    request: (method, path, body) =>
      sendAdminRequest(input.tlsProxyBase, privateKeyPem, input.manifest, { method, path, body }),
  }
}

function adminToken(privateKeyPem: string, manifest: RuntimeManifest): string {
  return signServiceToken({
    privateKeyPem,
    keyId: 'qacy-model-admin-key-1',
    clientId: 'qacy-model-admin',
    issuer: manifest.identity.issuer,
    audience: manifest.identity.audience,
    environment: manifest.identity.environment ?? 'test',
    tenantId: manifest.identity.tenantId,
    ownerNamespace: 'ns_qacy_model_admin',
    scope: 'model.admin',
    actorId: 'qacy-model-admin',
    ttlSeconds: 60,
  }).token
}

async function sendAdminRequest(
  tlsProxyBase: string,
  privateKeyPem: string,
  manifest: RuntimeManifest,
  request: { method: string; path: string; body?: unknown },
): Promise<AdminResponse> {
  const { method, path, body } = request
  const response = await fetch(`${tlsProxyBase}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${adminToken(privateKeyPem, manifest)}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
  })
  const text = await response.text()
  return { status: response.status, body: parseAdminBody(text), text }
}

export function qaCyModelProfiles(): ModelProfile[] {
  return [
    {
      profileKey: 'transcription-default',
      purpose: 'speech.transcribe',
      modelId: 'qacy-asr-synthetic-v1',
      parameters: {
        language: { type: 'enum', enum: ['zh', 'en'], default: 'zh' },
        punctuation: { type: 'boolean', default: true },
      },
    },
    {
      profileKey: 'book-ideas-default',
      purpose: 'book.ideas',
      modelId: 'synthetic-book-ideas',
      parameters: {},
    },
    { profileKey: 'free-default', purpose: 'book.free', modelId: 'synthetic-book-free', parameters: {} },
    {
      profileKey: 'recipe-patch-default',
      purpose: 'recipe.patch',
      modelId: 'qacy-recipe-patch-v1',
      parameters: {},
    },
  ]
}

export async function ensureModelProfile(
  client: ModelAdminClient,
  profile: ModelProfile,
  providerUrl: string,
): Promise<void> {
  const config = {
    provider: 'http',
    modelId: profile.modelId,
    credentialAlias: 'qacy-http-cred',
    capabilities: [profile.purpose],
    parameters: profile.parameters,
    generation: profile.generation,
    rateLimit: null,
    providerOptions: { endpoint: providerUrl },
  }
  const created = await client.request('POST', '/v1/models/profiles', {
    profileKey: profile.profileKey,
    purpose: profile.purpose,
    displayName: profile.profileKey,
    config,
  })
  if (created.status === 409) {
    const updated = await client.request(
      'PUT',
      `/v1/models/profiles/${encodeURIComponent(profile.profileKey)}`,
      { config },
    )
    assert.equal(updated.status, 200, `更新模型配置失败 ${profile.profileKey}: ${updated.text}`)
  } else {
    assert.equal(created.status, 201, `创建模型配置失败 ${profile.profileKey}: ${created.text}`)
  }
  const published = await client.request(
    'POST',
    `/v1/models/profiles/${encodeURIComponent(profile.profileKey)}/publish`,
    {},
  )
  assert.equal(published.status, 201, `发布模型配置失败 ${profile.profileKey}: ${published.text}`)
}

export async function seedModelGateway(
  client: ModelAdminClient,
  providerUrl: string,
  profiles = qaCyModelProfiles(),
): Promise<void> {
  const credential = await client.request('POST', '/v1/models/credentials', {
    alias: 'qacy-http-cred',
    provider: 'http',
    mode: 'mock',
  })
  assert.ok(
    credential.status === 201 || credential.status === 409,
    `创建本地模型凭据失败 ${credential.status}: ${credential.text}`,
  )
  for (const profile of profiles) {
    await ensureModelProfile(client, profile, providerUrl)
  }
}

function businessToken(
  runtimeSecrets: RuntimeSecrets,
  manifest: RuntimeManifest,
  ownerNamespace: string,
  actorId: string,
  scopes: string,
): string {
  return signServiceToken({
    privateKeyPem: runtimeSecrets.primaryPrivateKeyPem,
    keyId: manifest.identity.primary.keyId,
    clientId: manifest.identity.primary.clientId,
    issuer: manifest.identity.issuer,
    audience: manifest.identity.audience,
    environment: manifest.identity.environment ?? 'test',
    tenantId: manifest.identity.tenantId,
    ownerNamespace,
    scope: scopes,
    actorId,
    ttlSeconds: 60,
  }).token
}

async function fetchPlatformRecord(
  url: string,
  headers: Record<string, string>,
  failurePrefix: string,
): Promise<PlatformRecord> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(15000),
  })
  const text = await response.text()
  assert.equal(response.status, 200, `${failurePrefix}: ${text}`)
  return { body: JSON.parse(text) as Record<string, unknown>, text }
}

export function createPlatformClients(input: {
  platformApiBase: string
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
}): PlatformClients {
  const { platformApiBase, manifest, runtimeSecrets } = input
  return {
    platformVersion: async (versionId, ownerNamespace, actorId) => {
      const token = businessToken(runtimeSecrets, manifest, ownerNamespace, actorId, FULL_SERVICE_SCOPE)
      const { body, text } = await fetchPlatformRecord(
        `${platformApiBase}/v1/storage/assets/${encodeURIComponent(versionId)}`,
        { Authorization: `Bearer ${token}` },
        `读取平台版本 ${versionId} 失败`,
      )
      const version = body.version
      assert.ok(typeof version === 'object' && version !== null, `平台版本响应缺少 version: ${text}`)
      return version as Record<string, unknown>
    },
    platformInvocation: async (invocationId, ownerNamespace, actorId) => {
      const token = businessToken(
        runtimeSecrets,
        manifest,
        ownerNamespace,
        actorId,
        `${FULL_SERVICE_SCOPE} model.execute`,
      )
      const { body, text } = await fetchPlatformRecord(
        `${platformApiBase}/v1/models/invocations/${encodeURIComponent(invocationId)}`,
        {
          Authorization: `Bearer ${token}`,
          'x-tenant-id': manifest.identity.tenantId,
          'x-namespace': ownerNamespace,
          'x-actor-id': actorId,
        },
        `读取平台模型调用 ${invocationId} 失败`,
      )
      const invocation = body.invocation
      assert.ok(
        typeof invocation === 'object' && invocation !== null,
        `平台模型调用响应缺少 invocation: ${text}`,
      )
      return invocation as Record<string, unknown>
    },
  }
}
