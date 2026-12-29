import { once } from 'node:events'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { IdentityConfigError, resolveIdentityConfig } from '../src/identity-config.ts'

type GatewayTransportCtor = new (
  platform: { baseUrl: string; timeoutMs: number },
  serviceJwt: NonNullable<ReturnType<typeof resolveIdentityConfig>['serviceJwt']>,
) => {
  credentialsFor(caller: { ownerNamespace: string; actorId: string }, scope: string, traceId: string): unknown
}

const bizKey = generateKeyPairSync('ed25519')
const adminKey = generateKeyPairSync('ed25519')
const bizPrivatePem = bizKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const adminPrivatePem = adminKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

function baseBizEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: bizPrivatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: 'biz-key-1',
    OPTISENSUS_SERVICE_JWT_ISSUER: 'optisensus-api',
    OPTISENSUS_SERVICE_JWT_AUDIENCE: 'tc-agent-runtime',
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: 'optisensus-business-api',
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: 'tenant-shared',
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'ns_default',
    OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe model.read model.execute',
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    ...overrides,
  }
}

function adminEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return baseBizEnv({
    OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: adminPrivatePem,
    OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: 'admin-key-1',
    OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: 'optisensus-platform-admin',
    OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: 'tenant-shared',
    OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: 'model.admin',
    ...overrides,
  })
}

function assertInvalidAdminIdentity(overrides: Record<string, string | undefined>, message: string): void {
  assert.throws(
    () => resolveIdentityConfig(adminEnv(overrides)),
    (error: unknown) => error instanceof IdentityConfigError,
    message,
  )
}

test('业务身份配置禁止包含管理员或 Worker 特权 scope，管理员身份必须独立 clientId 与私钥', () => {
  assert.throws(
    () => resolveIdentityConfig(baseBizEnv({ OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe model.admin' })),
    (error: unknown) => error instanceof IdentityConfigError,
    '业务身份 scope 包含 model.admin 必须拒绝',
  )
  assert.throws(
    () => resolveIdentityConfig(baseBizEnv({ OPTISENSUS_SERVICE_JWT_SCOPE: 'media.worker' })),
    (error: unknown) => error instanceof IdentityConfigError,
    '业务身份 scope 包含 media.worker 必须拒绝',
  )
  assert.throws(
    () => resolveIdentityConfig(baseBizEnv({ OPTISENSUS_SERVICE_JWT_SCOPE: 'storage.admin' })),
    (error: unknown) => error instanceof IdentityConfigError,
    '业务身份 scope 包含 storage.admin 必须拒绝',
  )

  assertInvalidAdminIdentity(
    { OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: 'optisensus-business-api' },
    '平台管理员身份与业务身份复用 clientId 必须拒绝',
  )
  assertInvalidAdminIdentity(
    { OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: bizPrivatePem },
    '平台管理员身份与业务身份复用 Ed25519 私钥必须拒绝',
  )
  assertInvalidAdminIdentity(
    { OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: 'model.admin model.execute' },
    '平台管理员身份 scope 仅允许 model.admin',
  )

  const ok = resolveIdentityConfig(adminEnv())
  const adminJwt = (ok as { platformAdminJwt?: { clientId: string; scope: string; catalogClientId: string } })
    .platformAdminJwt
  assert.ok(adminJwt, '应解析独立的 platformAdminJwt 配置')
  assert.equal(adminJwt.clientId, 'optisensus-platform-admin')
  assert.equal(adminJwt.scope, 'model.admin')
  assert.equal(adminJwt.catalogClientId, 'optisensus-business-api')
})

test('MP-005-C 业务模型网关传输层绝不允许签发 model.admin', async () => {
  const gatewayUrl = new URL('../dist/model-gateway-http.js', import.meta.url).href
  const { ModelGatewayTransport } = (await import(gatewayUrl)) as {
    ModelGatewayTransport: GatewayTransportCtor
  }
  const cfg = resolveIdentityConfig(baseBizEnv()).serviceJwt
  assert.ok(cfg)
  const transport = new ModelGatewayTransport({ baseUrl: 'http://127.0.0.1:4000', timeoutMs: 1000 }, cfg)
  assert.throws(
    () =>
      transport.credentialsFor(
        { ownerNamespace: 'ns_alpha', actorId: 'user-1' },
        'model.admin',
        'trace-1234',
      ),
    (error: unknown) => error instanceof Error && error.name === 'IdentityConfigError',
    '业务传输层必须拒绝 model.admin 签发',
  )
})

const chatModes = {
  api: 'chat.completions',
  nativeTools: true,
  strictJsonSchema: true,
  jsonSchema: false,
  promptJson: true,
  evidence: '模拟接口',
  limitations: '封闭对象',
}

test('MP-SCHEMA 能力目录保留版本声明，非法声明整条拒绝，模式拒绝保留 422', async () => {
  const { parseCapabilitiesResponse } = (await import(
    new URL('../dist/mp-005-views.js', import.meta.url).href
  )) as typeof import('../src/mp-005-views.ts')
  const { failModelUpstream } = (await import(
    new URL('../dist/model-gateway-http.js', import.meta.url).href
  )) as typeof import('../src/model-gateway-http.ts')
  const profile = {
    profileKey: 'chat',
    purpose: 'text.chat',
    displayName: '测试',
    provider: 'bailian',
    modelId: 'chat-v1',
    configVersion: 3,
    capabilities: ['text.generate'],
    parameters: {},
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
  }
  const read = (extra: object) =>
    parseCapabilitiesResponse({
      contractVersion: '0.8.0',
      traceId: 'fixture',
      profiles: [{ ...profile, ...extra }],
    })
  assert.deepEqual(read({}), [profile])
  assert.deepEqual(read({ chatModes }), [{ ...profile, chatModes }])
  assert.equal(read({ chatModes: { ...chatModes, strictJsonSchema: 'true' } }), undefined)
  assert.equal(read({ chatModes, provider: 'http' }), undefined)
  for (const code of ['MODEL_MODE_UNSUPPORTED', 'MODEL_SCHEMA_UNSUPPORTED'])
    assert.throws(() => failModelUpstream(422, { code }, 'execution'), { code, status: 422 })
})

test('MP-SCHEMA 管理端读取已发布档案保留七字段并拦截未知字段', async () => {
  const { parseProfileResponse } = (await import(
    new URL('../dist/mp-005-admin-views.js', import.meta.url).href
  )) as typeof import('../src/mp-005-admin-views.ts')
  const now = '2026-12-28T00:00:00.000Z'
  const read = (modes: unknown) =>
    parseProfileResponse({
      contractVersion: '0.8.0',
      traceId: 'fixture',
      profile: {
        profileKey: 'chat',
        purpose: 'text.chat',
        displayName: '测试',
        publishedVersion: 2,
        enabled: true,
        authorization: { state: 'active', authorized: true, expiresAt: null },
        createdBy: 'admin',
        createdAt: now,
        updatedAt: now,
        draftUpdatedBy: 'admin',
        draftUpdatedAt: now,
        draft: {
          provider: 'bailian',
          modelId: 'chat-v1',
          credentialAlias: 'fixture',
          capabilities: ['text.generate'],
          parameters: {},
          chatModes: modes,
        },
      },
    })
  assert.deepEqual(read(chatModes)?.draft.chatModes, chatModes)
  assert.equal(read({ ...chatModes, secret: 'synthetic' }), undefined)
})

test('MP-SCHEMA 目录读取显式协商能力字段，旧服务返回普通 JSON 时不重试', async (t) => {
  const { ModelGatewayClient } = (await import(
    new URL('../dist/model-gateway.client.js', import.meta.url).href
  )) as typeof import('../src/model-gateway.client.ts')
  const { ModelConfigClient } = (await import(
    new URL('../dist/model-config.client.js', import.meta.url).href
  )) as typeof import('../src/model-config.client.ts')
  const identity = resolveIdentityConfig(adminEnv())
  const seen: unknown[] = []
  const server = createServer((req, res) => {
    seen.push([req.url, req.headers.accept])
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ contractVersion: '0.8.0', traceId: 'fixture', profiles: [] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const platform = { baseUrl: 'http://127.0.0.1:' + String(address.port), timeoutMs: 3000 }
  const caller = { actorId: 'tester', ownerNamespace: 'ns_alpha' }
  const gateway = new ModelGatewayClient(platform, identity.serviceJwt)
  const admin = new ModelConfigClient(platform, identity.platformAdminJwt)
  assert.deepEqual(await gateway.listCapabilities(caller, {}, 'fixture'), [])
  assert.deepEqual(await admin.listProfiles(caller, undefined, 'fixture'), [])
  const accept = 'application/vnd.mp005.chat+json, application/json'
  assert.deepEqual(seen, [
    ['/v1/models/capabilities', accept],
    ['/v1/models/profiles', accept],
  ])
})

test('OPT-JIMENG 目录保留混合模式和 12 项参考，拒绝非法模式与其他供应商越界', async () => {
  const { parseCapabilitiesResponse } = (await import(
    new URL('../dist/mp-005-views.js', import.meta.url).href
  )) as typeof import('../src/mp-005-views.ts')
  const read = (provider: string, modes?: string[]) =>
    parseCapabilitiesResponse({
      contractVersion: '0.8.0',
      traceId: 'fixture',
      profiles: [
        {
          profileKey: 'local',
          purpose: 'media.generate',
          displayName: '合成',
          provider,
          modelId: 'seedance2.0mini',
          configVersion: 1,
          capabilities: ['media.generate'],
          parameters: {},
          rateLimit: null,
          available: true,
          unavailableReason: null,
          authorization: { state: 'active', authorized: true, expiresAt: null },
          generation: {
            kinds: ['video'],
            aspectRatios: ['9:16'],
            resolutions: ['720p'],
            maxCount: 1,
            referenceRoles: ['reference'],
            maxReferences: 12,
            workflows: [],
            ...(modes && { modes }),
          },
        },
      ],
    })
  assert.deepEqual(read('jimeng', ['multimodal2video'])?.[0]?.generation?.modes, ['multimodal2video'])
  assert.equal(read('jimeng', ['session']), undefined)
  assert.equal(read('seedance'), undefined)
})

test('OPT-JIMENG 刷新目录按服务环境、租户、命名空间和获批版本隔离', async (t) => {
  const { ModelGatewayClient } = (await import(
    new URL('../dist/model-gateway.client.js', import.meta.url).href
  )) as typeof import('../src/model-gateway.client.ts')
  const grant = {
    purpose: 'media.generate',
    environment: 'test',
    tenantId: 'tenant-shared',
    ownerNamespace: 'ns_alpha',
    profileKey: 'local',
    modelId: 'seedance2.0mini',
    configVersion: 1,
    accountTerms: true,
    watermark: true,
    portraitRights: true,
    webConfirmation: true,
  }
  const original = process.env.OPTISENSUS_JIMENG_APPROVAL
  t.after(() => {
    if (original === undefined) delete process.env.OPTISENSUS_JIMENG_APPROVAL
    else process.env.OPTISENSUS_JIMENG_APPROVAL = original
  })
  let modelId = grant.modelId
  const server = syntheticCatalog(() => modelId)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const client = new ModelGatewayClient(
    { baseUrl: 'http://127.0.0.1:' + addr.port, timeoutMs: 3000 },
    resolveIdentityConfig(baseBizEnv()).serviceJwt,
  )
  const read = (ownerNamespace = 'ns_alpha') =>
    client.listCapabilities({ actorId: 'tester', ownerNamespace }, { purpose: 'media.generate' }, 'fixture')
  delete process.env.OPTISENSUS_JIMENG_APPROVAL
  assert.deepEqual(await read(), [])
  process.env.OPTISENSUS_JIMENG_APPROVAL = JSON.stringify(grant)
  assert.equal((await read())[0]?.modelId, grant.modelId)
  assert.deepEqual(await read('ns_beta'), [])
  process.env.OPTISENSUS_JIMENG_APPROVAL = JSON.stringify([{ ...grant, purpose: 'video.generate' }, grant])
  assert.equal((await read())[0]?.modelId, grant.modelId)
  for (const patch of [
    { purpose: 'video.generate' },
    { environment: 'other' },
    { configVersion: 2 },
    { webConfirmation: false },
    { tenantId: 'other' },
  ]) {
    process.env.OPTISENSUS_JIMENG_APPROVAL = JSON.stringify({ ...grant, ...patch })
    assert.deepEqual(await read(), [])
  }
  modelId = 'seedance2.5'
  process.env.OPTISENSUS_JIMENG_APPROVAL = JSON.stringify({ ...grant, modelId })
  assert.deepEqual(await read(), [])
})

function syntheticCatalog(current: () => string) {
  return createServer((_req, res) =>
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        contractVersion: '0.8.0',
        traceId: 'fixture',
        profiles: [
          {
            profileKey: 'local',
            purpose: 'media.generate',
            displayName: '合成',
            provider: 'jimeng',
            modelId: current(),
            configVersion: 1,
            capabilities: ['media.generate'],
            parameters: { prompt: { type: 'string' }, durationSec: { type: 'integer', min: 4, max: 15 } },
            rateLimit: null,
            available: true,
            unavailableReason: null,
            authorization: { state: 'active', authorized: true, expiresAt: null },
            generation: {
              kinds: ['video'],
              aspectRatios: ['9:16'],
              resolutions: ['720p'],
              maxCount: 1,
              referenceRoles: [],
              maxReferences: 0,
              workflows: [],
              modes: ['text2video'],
            },
          },
        ],
      }),
    ),
  )
}

test('OPT-JIMENG 契约容纳 12 项，非即梦档案仍拒绝第 9 项', async () => {
  const { parseGenerationConfigInput } = (await import(
    new URL('../dist/mp-005-admin-generation.js', import.meta.url).href
  )) as typeof import('../src/mp-005-admin-generation.ts')
  for (const provider of ['happywan', 'seedance']) {
    assert.equal(parseGenerationConfigInput({ kinds: ['video'], maxReferences: 9 }, provider), undefined)
    assert.ok(parseGenerationConfigInput({ kinds: ['video'], maxReferences: 8 }, provider))
  }
  assert.ok(parseGenerationConfigInput({ kinds: ['video'], maxReferences: 12 }, 'jimeng'))
})
