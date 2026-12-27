import assert from 'node:assert/strict'
import { signActorToken } from '../../../../tools/dev/integration/identity-token.mts'
import { startQaLoadEnvironment, type QaLoadEnvironment } from './qa-load-environment.mts'
import {
  MP005_VERSION,
  assertServiceOutputClean,
  countOf,
  modelAdminFor,
  newRunId,
  platformErrorCode,
  platformJson,
  recordOf,
  requiredEnv,
  shortTag,
  type JsonRecord,
} from './qa-shared-real-external-common.mts'

type ModelInputs = {
  runId: string
  tag: string
  apiKey: string
  credentialKey: string
  modelId: string
  target: { endpoint: string; chatPath: string }
  admin: ReturnType<typeof modelAdminFor>
}

function bailianTarget(raw: string): { endpoint: string; chatPath: string } {
  const url = new URL(raw.trim())
  assert.equal(url.username, '')
  assert.equal(url.password, '')
  assert.equal(url.search, '')
  assert.equal(url.hash, '')
  const pathname = url.pathname.replace(/\/+$/u, '')
  if (!pathname.endsWith('/chat/completions'))
    return { endpoint: url.href.replace(/\/+$/u, ''), chatPath: '/chat/completions' }
  url.pathname = pathname.slice(0, -'/chat/completions'.length) || '/'
  return { endpoint: url.href.replace(/\/+$/u, ''), chatPath: '/chat/completions' }
}

function modelInputs(): ModelInputs {
  const runId = newRunId()
  return {
    runId,
    tag: shortTag(runId),
    apiKey: requiredEnv('PLATFORM_BOOTSTRAP_BAILIAN_API_KEY'),
    credentialKey: requiredEnv('PLATFORM_MODEL_CREDENTIAL_KEY'),
    modelId: requiredEnv('PLATFORM_BOOTSTRAP_BAILIAN_CHAT_MODEL'),
    target: bailianTarget(requiredEnv('PLATFORM_BOOTSTRAP_BAILIAN_BASE_URL')),
    admin: modelAdminFor(runId),
  }
}

async function createCredential(env: QaLoadEnvironment, inputs: ModelInputs, alias: string): Promise<void> {
  const response = await platformJson(`${env.urls.platformApi}/v1/models/credentials`, {
    method: 'POST',
    token: inputs.admin.token(env.context.manifest, 'platform-admin'),
    catalogClientId: env.context.manifest.identity.primary.clientId,
    body: { alias, provider: 'bailian', mode: 'encrypted', secret: inputs.apiKey },
  })
  assert.equal(
    response.status,
    201,
    `模型凭据创建失败（${response.status} ${platformErrorCode(response.body) ?? ''}）`,
  )
  assert.equal(JSON.stringify(response.body).includes(inputs.apiKey), false)
}

function profileConfig(inputs: ModelInputs, alias: string): JsonRecord {
  return {
    provider: 'bailian',
    modelId: inputs.modelId,
    credentialAlias: alias,
    capabilities: ['text.generate'],
    parameters: { max_tokens: { type: 'integer', required: true, min: 1, max: 32 } },
    rateLimit: null,
    providerOptions: { ...inputs.target, timeoutMs: 30_000 },
  }
}

async function createProfile(
  env: QaLoadEnvironment,
  inputs: ModelInputs,
  alias: string,
  profileKey: string,
): Promise<void> {
  const response = await platformJson(`${env.urls.platformApi}/v1/models/profiles`, {
    method: 'POST',
    token: inputs.admin.token(env.context.manifest, 'platform-admin'),
    catalogClientId: env.context.manifest.identity.primary.clientId,
    body: {
      profileKey,
      purpose: 'text.generate',
      displayName: 'QA-SHARED 真实文本接口最小冒烟',
      config: profileConfig(inputs, alias),
    },
  })
  assert.equal(
    response.status,
    201,
    `模型档案创建失败（${response.status} ${platformErrorCode(response.body) ?? ''}）`,
  )
}

async function publishProfile(
  env: QaLoadEnvironment,
  inputs: ModelInputs,
  profileKey: string,
): Promise<void> {
  const response = await platformJson(
    `${env.urls.platformApi}/v1/models/profiles/${encodeURIComponent(profileKey)}/publish`,
    {
      method: 'POST',
      token: inputs.admin.token(env.context.manifest, 'platform-admin'),
      catalogClientId: env.context.manifest.identity.primary.clientId,
      body: { changeSummary: 'QA-SHARED 真实文本接口最小冒烟' },
    },
  )
  assert.equal(
    response.status,
    201,
    `模型档案发布失败（${response.status} ${platformErrorCode(response.body) ?? ''}）`,
  )
}

async function configureModel(
  env: QaLoadEnvironment,
  inputs: ModelInputs,
  profileKey: string,
): Promise<void> {
  const alias = `qa-shared-${inputs.tag}-bailian`
  await createCredential(env, inputs, alias)
  await createProfile(env, inputs, alias, profileKey)
  await publishProfile(env, inputs, profileKey)
}

async function requestInvocation(
  env: QaLoadEnvironment,
  inputs: ModelInputs,
  profileKey: string,
): Promise<{ status: number; body: unknown }> {
  const manifest = env.context.manifest
  const actorId = 'qa-shared-model-user'
  const scope = [...new Set([...manifest.identity.primary.requiredScopes, 'model.execute'])].join(' ')
  const token = signActorToken({
    manifest,
    runtimeSecrets: env.context.runtimeSecrets,
    actor: 'primary',
    ownerNamespace: env.groups.cy.namespace,
    actorId,
    scope,
    ttlSeconds: 60,
  }).token
  return platformJson(`${env.urls.platformApi}/v1/models/invocations`, {
    method: 'POST',
    token,
    body: {
      contractVersion: MP005_VERSION,
      context: {
        clientId: manifest.identity.primary.clientId,
        environment: manifest.identity.environment,
        tenantId: manifest.identity.tenantId,
        namespace: env.groups.cy.namespace,
        actorId,
        traceId: `qa-shared-model-${inputs.tag}`,
      },
      purpose: 'text.generate',
      profileKey,
      idempotencyKey: `qa-shared-model-${inputs.tag}-1`,
      parameters: { max_tokens: 16 },
      input: { prompt: 'Return exactly: OK' },
    },
  })
}

async function assertModelSucceeded(
  env: QaLoadEnvironment,
  inputs: ModelInputs,
  response: { status: number; body: unknown },
): Promise<JsonRecord> {
  assert.equal(response.status, 202)
  const body = recordOf(response.body, '模型调用响应')
  const invocation = recordOf(body.invocation, '模型调用结果')
  assert.equal(invocation.provider, 'bailian')
  assert.equal(invocation.modelId, inputs.modelId)
  assert.equal(invocation.purpose, 'text.generate')
  const invocationError =
    typeof invocation.error === 'object' && invocation.error !== null && !Array.isArray(invocation.error)
      ? (invocation.error as JsonRecord)
      : undefined
  const invocationErrorCode = typeof invocationError?.code === 'string' ? invocationError.code : undefined
  assert.equal(invocation.status, 'succeeded', `模型调用失败（${invocationErrorCode ?? 'UNKNOWN'}）`)
  const output = recordOf(invocation.output, '模型输出')
  assert.ok(typeof output.text === 'string' && output.text.trim().length > 0)
  const usage = recordOf(invocation.usage, '模型用量')
  const inputTokens = countOf(usage.inputTokens)
  const outputTokens = countOf(usage.outputTokens)
  const totalTokens = countOf(usage.totalTokens)
  assert.equal(totalTokens, inputTokens + outputTokens)
  assert.ok(totalTokens > 0)
  assert.equal(JSON.stringify(response.body).includes(inputs.apiKey), false)
  assert.equal(JSON.stringify(response.body).includes(inputs.credentialKey), false)
  await assertServiceOutputClean(env, [inputs.apiKey, inputs.credentialKey])
  return {
    runId: inputs.runId,
    calls: 1,
    provider: 'bailian',
    purpose: 'text.generate',
    status: 'succeeded',
    inputTokens,
    outputTokens,
    totalTokens,
    feeVerified: false,
    serviceLogSecrets: false,
  }
}

export async function runRealModelScenario(): Promise<void> {
  const inputs = modelInputs()
  const profileKey = `qa-shared-${inputs.tag}-text`
  let env: QaLoadEnvironment | undefined
  let primaryError: unknown
  let record: JsonRecord | undefined
  try {
    env = await startQaLoadEnvironment({
      runId: inputs.runId,
      platformEntry: 'platform/api/src/main.ts',
      platformEnv: (context) => ({
        ...inputs.admin.env(context.manifest),
        PLATFORM_MODEL_CREDENTIAL_KEY: inputs.credentialKey,
        PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'false',
      }),
      serviceSecrets: [inputs.apiKey, inputs.credentialKey],
    })
    await configureModel(env, inputs, profileKey)
    const response = await requestInvocation(env, inputs, profileKey)
    record = await assertModelSucceeded(env, inputs, response)
  } catch (error) {
    primaryError = error
  } finally {
    await env?.dispose().catch((error: unknown) => {
      primaryError = primaryError === undefined ? error : new AggregateError([primaryError, error])
    })
  }
  if (primaryError !== undefined) throw primaryError
  assert.ok(record)
  console.log(`QA_SHARED_REAL_MODEL_RECORD ${JSON.stringify(record)}`)
}
