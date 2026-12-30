import assert from 'node:assert/strict'
import { createPrivateKey, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { MP005_CONTRACT } from '../src/mp-005-contract.ts'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'
import { startManagedService } from '../../../tools/dev/integration/process-runner.mts'
import { secretValuesOf } from '../../../tools/dev/integration/safety.mts'
import { buildPlatformApiEnv } from '../../../tools/dev/integration/service-env.mts'
import { prepareQaLoadSetup, type QaLoadSetup } from './support/qa-load-environment-setup.mts'
import { clip } from './support/qa-runtime-mediakit-vendor.mts'

export const profileKey = 'qa-cost-profile'
export const credentialAlias = 'qa-cost-synthetic'
export const modelId = 'qa-seedance'
export const cny = (amount: string) => ({ currency: 'CNY', amount }) as const

async function vendor(s: QaLoadSetup, secret: string) {
  const video = clip(false)
  let endpoint = ''
  let sent = 0
  const server = createServer((req, res) => {
    req.resume()
    if (
      req.method === 'POST' &&
      req.url === '/chat/completions' &&
      req.headers.authorization === 'Bearer ' + secret
    ) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(textResponse(++sent))
      return
    }
    if (req.method === 'GET' && req.url === '/clip.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': video.length }).end(video)
      return
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/api/v3/contents/generations/tasks' ||
      req.headers.authorization !== 'Bearer ' + secret
    ) {
      res.writeHead(403).end()
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        id: 'synthetic-task-' + ++sent,
        status: 'succeeded',
        content: { video_url: endpoint + '/clip.mp4' },
        usage: { total_tokens: 50000, input_tokens: 30000, output_tokens: 20000 },
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  s.defer(
    () =>
      new Promise<void>((done) => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  )
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  endpoint = 'http://127.0.0.1:' + address.port
  return { endpoint, count: () => sent }
}

function controls(s: QaLoadSetup, caller: { actorId: string; ownerNamespace: string }, key: string) {
  return async (path: string, body: unknown, status = 200, admin = true, traceId: string = randomUUID()) => {
    const { manifest, runtimeSecrets } = s.context
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      ...caller,
      ...(admin
        ? {
            scope: 'model.admin',
            clientId: 'qa-cost-admin',
            keyId: 'model-admin-primary',
            signingKeyPem: key,
          }
        : { scope: 'platform.probe model.execute' }),
    })
    const res = await fetch(s.urls.platformApi + '/v1/models/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + token,
        'x-trace-id': traceId,
      },
      body: JSON.stringify(body),
    })
    const data: unknown = await res.json()
    assert.ok(data && typeof data === 'object')
    assert.equal(
      res.status,
      status,
      path + ' ' + res.status + ' ' + ('code' in data ? String(data.code) : ''),
    )
    return data
  }
}

async function start(s: QaLoadSetup, adminKey: string) {
  const { state, secrets, runtimeSecrets } = s.context
  const env = {
    ...buildPlatformApiEnv({ ...s.context, ports: state.ports, databaseName: state.databaseName }),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    PLATFORM_CAPACITY_POLICY: '',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '1048576',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES: 'video/mp4',
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_MODEL_CREDENTIAL_KEY: randomBytes(32).toString('hex'),
    PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: adminKey,
    PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: 'qa-cost-admin',
  }
  const service = await startManagedService({
    name: 'platform',
    cwd: s.runtimeRoot,
    args: [resolve(s.runtimeRoot, 'platform/api/dist/main.js')],
    env,
    timeoutMs: 20000,
    secrets: [...secretValuesOf(secrets, runtimeSecrets), env.PLATFORM_MODEL_CREDENTIAL_KEY],
    ready: async () =>
      (
        await fetch(s.urls.platformApi + '/health', {
          headers: { 'x-trace-id': randomUUID() },
          signal: AbortSignal.timeout(1500),
        }).catch(() => null)
      )?.ok === true,
  })
  s.defer(async () => {
    await service.stop()
  })
}

async function publish(post: ReturnType<typeof controls>, secret: string, endpoint: string) {
  await post('credentials', { alias: credentialAlias, provider: 'seedance', mode: 'encrypted', secret }, 201)
  await post(
    'profiles',
    {
      profileKey,
      purpose: 'media.generate',
      displayName: '合成视频计费',
      config: {
        provider: 'seedance',
        modelId,
        credentialAlias,
        capabilities: ['media.generate'],
        parameters: {
          prompt: { type: 'string', required: true },
          durationSec: { type: 'integer', required: true, min: 1, max: 60 },
        },
        generation: {
          kinds: ['video'],
          aspectRatios: ['16:9'],
          resolutions: ['720p'],
          maxCount: 1,
          referenceRoles: ['reference'],
          maxReferences: 1,
        },
        providerOptions: { endpoint, timeoutMs: 5000, downloadTimeoutMs: 5000, maxVideoBytes: 8000000 },
      },
    },
    201,
  )
  await post('profiles/' + profileKey + '/publish', {}, 201)
}

async function loadClient() {
  const module: unknown = await import(new URL('../dist/model-gateway.client.js', import.meta.url).href)
  assert.ok(
    module &&
      typeof module === 'object' &&
      'ModelGatewayClient' in module &&
      typeof module.ModelGatewayClient === 'function',
  )
  return module.ModelGatewayClient as typeof import('../src/model-gateway.client.ts').ModelGatewayClient
}

export async function fixture(t: TestContext) {
  const s = await prepareQaLoadSetup(resolve(import.meta.dirname, '../../..'))
  t.after(async () => {
    await s.dispose()
    assert.equal(existsSync(s.workspace), false)
    t.diagnostic('临时环境清理完成 ' + s.runId)
  })
  const { manifest, runtimeSecrets, state } = s.context
  const scope = state.scopes.find((row) => row.identityKey === 'ic' && row.workbench === 'ic')
  assert.ok(scope)
  const caller = { actorId: scope.userId, ownerNamespace: scope.ownerNamespace }
  const admin = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const secret = randomBytes(24).toString('hex')
  const { endpoint, count } = await vendor(s, secret)
  await start(s, admin.publicKey)
  const post = controls(s, caller, admin.privateKey)
  await publish(post, secret, endpoint)
  const { issuer, audience, environment, tenantId, primary } = manifest.identity
  const Client = await loadClient()
  const client = new Client(
    { baseUrl: s.urls.platformApi, timeoutMs: 15000 },
    {
      privateKey: createPrivateKey(runtimeSecrets.primaryPrivateKeyPem),
      keyId: primary.keyId,
      clientId: primary.clientId,
      issuer,
      audience,
      environment,
      tenantId,
      ownerNamespace: caller.ownerNamespace,
      scope: 'platform.probe',
      ttlSeconds: 30,
    },
  )
  const stale = async (request: object) => {
    const traceId = randomUUID()
    const context = {
      clientId: primary.clientId,
      environment,
      tenantId,
      namespace: caller.ownerNamespace,
      actorId: caller.actorId,
      traceId,
    }
    const result = await post(
      'invocations',
      { contractVersion: MP005_CONTRACT.version, context, ...request },
      409,
      false,
      traceId,
    )
    assert.partialDeepStrictEqual(result, { code: 'PRICE_CHANGED' })
  }
  const publishText = () => publishTextFixture(post, secret, endpoint)
  return { caller, client, count, post, stale, publishText }
}

function textResponse(sent: number) {
  return JSON.stringify({
    id: 'synthetic-text-' + sent,
    choices: [{ message: { content: '合成输出', reasoning_content: '模型内部内容' }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: 43,
      completion_tokens: 13,
      total_tokens: 56,
      prompt_tokens_details: { cached_tokens: 0 },
      completion_tokens_details: { reasoning_tokens: 10 },
    },
  })
}

async function publishTextFixture(post: ReturnType<typeof controls>, secret: string, endpoint: string) {
  const credentialAlias = 'text-alias',
    profileKey = 'test-chat',
    modelId = 'chat-fixture'
  await post('credentials', { alias: credentialAlias, provider: 'bailian', mode: 'encrypted', secret }, 201)
  await post(
    'profiles',
    {
      profileKey,
      purpose: 'text.generate',
      displayName: '合成文本计量',
      config: {
        provider: 'bailian',
        credentialAlias,
        modelId,
        parameters: {},
        capabilities: ['text.generate'],
        providerOptions: { endpoint, timeoutMs: 5000, textPolicy: { effort: 'high' } },
      },
    },
    201,
  )
  await post('profiles/' + profileKey + '/publish', {}, 201)
  return { credentialAlias, profileKey, modelId }
}
