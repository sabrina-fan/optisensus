import assert from 'node:assert/strict'
import { createPrivateKey, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { TestContext } from 'node:test'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'
import { MP006_UNPINNED_VERSION } from '../src/mp-006-contract.ts'
import { createAdminKey } from './qa-ic-ai-runtime-platform.mts'
import { startQaLoadEnvironment, type QaLoadEnvironment } from './support/qa-load-environment.mts'
import { check, sessionOf, type Session } from './qa-realtime-pair-contract.mts'

import { vendor } from './qa-realtime-pair-vendor.mts'
import { stream, rejected } from './qa-realtime-pair-stream.mts'

const adminId = 'qa-realtime-admin'
const path = '/v1/speech/realtime-transcriptions'
const purpose = 'speech.transcribe.realtime'
const profileKey = 'qa-realtime'
function signed(env: QaLoadEnvironment, privateKey: string) {
  const { manifest, runtimeSecrets } = env.context
  const { primary, environment, tenantId } = manifest.identity
  const { namespace, account } = env.groups.ic
  const owner = account.userId
  function authorization(scope: string, actorId = owner) {
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId,
      ownerNamespace: namespace,
      scope: scope === 'model.admin' ? scope : 'platform.probe ' + scope,
      ...(scope === 'model.admin' && {
        clientId: adminId,
        keyId: 'model-admin-primary',
        signingKeyPem: privateKey,
      }),
    })
    return 'Bearer ' + token
  }
  return { authorization, owner, namespace, clientId: primary.clientId, environment, tenantId }
}
function transport(env: QaLoadEnvironment, identity: ReturnType<typeof signed>) {
  const { authorization, owner } = identity
  async function call(
    route: string,
    scope: string,
    status: number,
    body?: object,
    {
      actor = owner,
      traceId = randomUUID(),
      code = 'FORBIDDEN',
    }: { actor?: string; traceId?: string; code?: string } = {},
  ) {
    const response = await fetch(env.urls.platformApi + route, {
      headers: {
        authorization: authorization(scope, actor),
        'x-trace-id': traceId,
        'content-type': 'application/json',
      },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const data = (await response.json()) as Record<string, unknown>
    assert.equal(response.status, status, route + ' ' + response.status + ' ' + String(data.code))
    if (status === 403) assert.equal(data.code, code)
    return data
  }
  return call
}
function service(env: QaLoadEnvironment, privateKey: string) {
  const identity = signed(env, privateKey)
  const { authorization, owner, namespace, clientId, environment, tenantId } = identity
  const call = transport(env, identity)
  async function create(key: string, status: number, actorId = owner, code = 'FORBIDDEN') {
    const traceId = randomUUID()
    const body = {
      contractVersion: MP006_UNPINNED_VERSION,
      idempotencyKey: key,
      context: { clientId, environment, tenantId, namespace, actorId, traceId },
      audio: { format: 'pcm_s16le', sampleRate: 16000, channels: 1 },
      model: { purpose, profileKey, parameters: {} },
    }
    check('SubmitRequest', body)
    const data = await call(path, 'speech.execute', status, body, { actor: actorId, traceId, code })
    if (status === 403) return
    assert.equal(data.traceId, traceId)
    return sessionOf(data)
  }
  return { call, create, authorization, owner }
}
type Signed = ReturnType<typeof service>
async function publish(api: Signed, endpoint: string, secret: string) {
  const post = (route: string, body: object, status = 201) =>
    api.call('/v1/models/' + route, 'model.admin', status, body)
  const provider = 'volcengine-agent-plan'
  const credentialAlias = 'qa-realtime-key'
  await post('credentials', { alias: credentialAlias, provider, mode: 'encrypted', secret })
  await post('profiles', {
    profileKey,
    purpose,
    displayName: '合成实时转写',
    config: {
      provider,
      modelId: 'bigmodel',
      credentialAlias,
      capabilities: ['speech.realtime-transcribe'],
      parameters: {},
      providerOptions: { endpoint, resourceId: 'synthetic-resource-id' },
    },
  })
  await post('profiles/' + profileKey + '/publish', {})
  await post('profiles/' + profileKey + '/authorization', { state: 'active' }, 200)
}

export async function pair(t: TestContext) {
  const keys = createAdminKey()
  const env = await startQaLoadEnvironment({
    platformEnv: {
      PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
      PLATFORM_MODEL_CREDENTIAL_KEY: randomBytes(32).toString('hex'),
      PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: keys.publicKey,
      PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: adminId,
    },
  })
  t.after(async () => {
    await env.dispose()
    assert.ok(!existsSync(env.workspace))
    t.diagnostic('已清理 ' + env.runId)
  })
  const api = service(env, keys.privateKey)
  const mock = await vendor(t)
  await publish(api, mock.endpoint, mock.secret)
  const usage = await usageReader(env)
  const route = (s: Session) => path + '/' + s.transcriptionId
  return {
    orders: mock.orders,
    revoke: async () => {
      await api.call('/v1/models/profiles/' + profileKey + '/authorization', 'model.admin', 200, {
        state: 'revoked',
      })
      await api.create('revoked', 403, api.owner, 'MODEL_AUTHORIZATION_REVOKED')
    },
    usage,
    connect: (s: Session) =>
      stream(t, env.urls.platformApi + s.stream.path, api.authorization('speech.execute')),
    read: async (s: Session) => sessionOf(await api.call(route(s), 'speech.read', 200)),
    cancel: async (s: Session) => sessionOf(await api.call(route(s) + '/cancel', 'speech.execute', 200, {})),
    denied: async (s: Session, key: string) => {
      const other = randomUUID()
      await api.call(route(s), 'speech.read', 403, undefined, { actor: other })
      await api.call(route(s) + '/cancel', 'speech.execute', 403, {}, { actor: other })
      await api.create(key, 403, other)
      await rejected(env.urls.platformApi + s.stream.path, api.authorization('speech.execute', other))
    },
    create: async (key: string, status: number) => {
      const view = await api.create(key, status)
      assert.ok(view)
      return view
    },
  }
}

async function usageReader(env: QaLoadEnvironment) {
  const module: unknown = await import(new URL('../dist/model-gateway.client.js', import.meta.url).href)
  assert.ok(module && typeof module === 'object' && 'ModelGatewayClient' in module)
  const Client =
    module.ModelGatewayClient as typeof import('../src/model-gateway.client.ts').ModelGatewayClient
  const { manifest, runtimeSecrets } = env.context
  const { primary, issuer, audience, environment, tenantId } = manifest.identity
  const { namespace: ownerNamespace, account } = env.groups.ic
  const client = new Client(
    { baseUrl: env.urls.platformApi, timeoutMs: 5000 },
    {
      privateKey: createPrivateKey(runtimeSecrets.primaryPrivateKeyPem),
      keyId: primary.keyId,
      clientId: primary.clientId,
      issuer,
      audience,
      environment,
      tenantId,
      ownerNamespace,
      scope: 'platform.probe',
      ttlSeconds: 30,
    },
  )
  return (s: Session) =>
    client.getUsageDetail({ ownerNamespace, actorId: account.userId }, s.usageId, randomUUID())
}
