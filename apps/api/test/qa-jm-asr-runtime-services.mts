import { seededOpeningId } from './support/qa-load-pricing.mts'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { TestContext } from 'node:test'
import { startQaLoadEnvironment, type QaLoadEnvironment } from './support/qa-load-environment.mts'
import { createApiClient } from './support/identity-http-client.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type SyntheticGroup,
} from './support/projects-http-flow.mts'
import { identity } from './support/qa-cny-runtime.mts'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'

const admin = 'qa-asr-admin'
function platform(env: QaLoadEnvironment, group: SyntheticGroup, signingKeyPem: string) {
  const { manifest, runtimeSecrets } = env.context
  const actorId = group.account.userId
  const ownerNamespace = group.namespace
  async function request(path: string, body?: unknown, status = 200) {
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId,
      ownerNamespace,
      ...(body === undefined
        ? { scope: 'platform.probe model.read speech.read' }
        : { scope: 'model.admin', clientId: admin, keyId: 'model-admin-primary', signingKeyPem }),
    })
    const res = await fetch(env.urls.platformApi + path, {
      ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
      headers: {
        authorization: 'Bearer ' + token,
        'x-trace-id': randomUUID(),
        'content-type': 'application/json',
        'x-actor-id': actorId,
        'x-namespace': ownerNamespace,
        'x-tenant-id': manifest.identity.tenantId,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const data: unknown = await res.json()
    assert.ok(data && typeof data === 'object')
    assert.equal(res.status, status, path + ' ' + ('code' in data ? String(data.code) : res.status))
    return data
  }
  return {
    post: (path: string, body: unknown, status = 200) => request('/v1/models/' + path, body, status),
    usage: (id: string) => request('/v1/usage/' + encodeURIComponent(id) + '/detail'),
    transcription: (id: string) => request('/v1/speech/transcriptions/' + encodeURIComponent(id)),
  }
}

export async function runtime(t: TestContext, meterOnly = false) {
  const keys = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const env = await startQaLoadEnvironment({
    platformEnv: {
      PLATFORM_MODEL_METER_ALL: String(meterOnly),
      PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
      PLATFORM_MODEL_CREDENTIAL_KEY: randomBytes(32).toString('hex'),
      PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: keys.publicKey,
      PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: admin,
    },
  })
  t.after(async () => {
    await env.dispose()
    assert.equal(existsSync(env.workspace), false)
    t.diagnostic('临时环境已清理 ' + env.runId)
  })
  // 负载套件默认网关把语音转到模拟器。本次业务进程直连中台，保留正式媒体 Worker。
  const overrides = {
    TC_PLATFORM_BASE_URL: env.urls.platformApi,
    OPTISENSUS_MODEL_METER_ONLY: String(meterOnly),
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny',
  }
  const { base, name } = await env.startExtraBusinessApi(overrides)
  const ctx = { ...env.ctx, client: createApiClient(base) }
  const group = meterOnly ? await createSyntheticGroup(ctx, 'qa-asr-meter', 'jm') : await identity(env, 'jm')
  const project = await createNamedProject(ctx, group, 'JM 文件转写回环')
  return {
    ctx,
    group,
    project,
    entitlementId: meterOnly ? null : seededOpeningId(env.context, group),
    async restartApis() {
      await env.stopService(name)
      await env.restartPlatformApi()
      const next = await env.startExtraBusinessApi(overrides, name)
      ctx.client = createApiClient(next.base)
    },
    ...platform(env, group, keys.privateKey),
  }
}
