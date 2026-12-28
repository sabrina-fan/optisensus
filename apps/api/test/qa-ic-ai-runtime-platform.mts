import { seededOpeningId } from './support/qa-load-pricing.mts'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { signActorToken } from '../../../tools/dev/integration/identity-token.mts'
import { startManagedService } from '../../../tools/dev/integration/process-runner.mts'
import { secretValuesOf } from '../../../tools/dev/integration/safety.mts'
import {
  buildBusinessApiEnv,
  buildPlatformApiEnv,
  type ServiceTarget,
} from '../../../tools/dev/integration/service-env.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import type { QaLoadSetup } from './support/qa-load-environment-setup.mts'
import { startQaLoadGateway, type QaLoadGateway } from './support/qa-load-gateway.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import {
  QA_IC_AI_CREDENTIAL,
  QA_IC_AI_MODEL,
  QA_IC_AI_PROFILE,
  type JsonRecord,
} from './qa-ic-ai-runtime-types.mts'

const ADMIN_CLIENT_ID = 'qa-ic-ai-admin'

export type AdminKey = {
  readonly publicKey: string
  readonly privateKey: string
}

export function createAdminKey(): AdminKey {
  return generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
}

export async function startTlsGateway(s: QaLoadSetup): Promise<QaLoadGateway> {
  const gateway = await startQaLoadGateway({
    routes: [],
    fallback: s.urls.platformApi,
    tlsDir: resolve(s.workspace, 'tls'),
  })
  s.defer(() => gateway.close())
  const trusted = getCACertificates('default')
  setDefaultCACertificates([...trusted, await readFile(gateway.caPath, 'utf8')])
  s.defer(async () => setDefaultCACertificates(trusted))
  return gateway
}

function serviceTarget(s: QaLoadSetup): ServiceTarget {
  const { state } = s.context
  return { ...s.context, ports: state.ports, databaseName: state.databaseName }
}

function platformEnvironment(input: {
  readonly target: ServiceTarget
  readonly credentialKey: string
  readonly admin: AdminKey
}): Record<string, string> {
  return {
    ...buildPlatformApiEnv(input.target),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    PLATFORM_CAPACITY_POLICY: '',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '1048576',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES:
      'application/octet-stream,image/png,image/jpeg,video/mp4,audio/mpeg,audio/wav',
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_MODEL_CREDENTIAL_KEY: input.credentialKey,
    PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: input.admin.publicKey,
    PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: ADMIN_CLIENT_ID,
  }
}

function businessEnvironment(target: ServiceTarget, gateway: QaLoadGateway): Record<string, string> {
  return {
    ...buildBusinessApiEnv(target),
    TC_PLATFORM_BASE_URL: gateway.url,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny',
  }
}

function servicePlan(s: QaLoadSetup, name: 'platform' | 'business') {
  return name === 'platform'
    ? { cwd: s.runtimeRoot, path: 'platform/api/dist/main.js' }
    : { cwd: resolve(s.repoRoot, 'apps/api'), path: 'dist/main.js' }
}

async function bootService(input: {
  readonly setup: QaLoadSetup
  readonly gateway: QaLoadGateway
  readonly credentialKey: string
  readonly name: 'platform' | 'business'
  readonly url: string
  readonly env: Record<string, string>
}) {
  const { setup: s, gateway, credentialKey, name, url, env } = input
  const plan = servicePlan(s, name)
  const service = await startManagedService({
    name,
    cwd: plan.cwd,
    args: [resolve(plan.cwd, plan.path)],
    env: { ...env, NODE_EXTRA_CA_CERTS: gateway.caPath },
    timeoutMs: 25000,
    secrets: [...secretValuesOf(s.context.secrets, s.context.runtimeSecrets), credentialKey],
    ready: async () =>
      (
        await fetch(url + '/health', {
          headers: { 'x-trace-id': randomUUID() },
          signal: AbortSignal.timeout(1500),
          redirect: 'error',
        }).catch(() => null)
      )?.ok === true,
  })
  let stopped = false
  const stop = async () => {
    if (stopped) return
    assert.ok((await service.stop()).stopped)
    stopped = true
  }
  s.defer(stop)
  return stop
}

export async function startPlatformServices(input: {
  readonly setup: QaLoadSetup
  readonly gateway: QaLoadGateway
  readonly credentialKey: string
  readonly admin: AdminKey
}) {
  const { setup: s, gateway, credentialKey, admin } = input
  const target = serviceTarget(s)
  const boot = {
    setup: s,
    gateway,
    credentialKey,
  }
  await bootService({
    ...boot,
    name: 'platform',
    url: s.urls.platformApi,
    env: platformEnvironment({ target, credentialKey, admin }),
  })
  const startBusiness = () =>
    bootService({
      ...boot,
      name: 'business',
      url: s.urls.businessApi,
      env: businessEnvironment(target, gateway),
    })
  let stopBusiness = await startBusiness()
  return async () => {
    await stopBusiness()
    stopBusiness = await startBusiness()
  }
}

function adminPost(input: {
  readonly setup: QaLoadSetup
  readonly group: SyntheticGroup
  readonly admin: AdminKey
}) {
  return async (path: string, body: unknown, status = 200): Promise<JsonRecord> => {
    const { setup: s, group, admin } = input
    const { manifest, runtimeSecrets } = s.context
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      actorId: group.account.userId,
      ownerNamespace: group.namespace,
      scope: 'model.admin',
      clientId: ADMIN_CLIENT_ID,
      keyId: 'model-admin-primary',
      signingKeyPem: admin.privateKey,
    })
    const response = await fetch(s.urls.platformApi + '/v1/models/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        authorization: 'Bearer ' + token,
        'x-trace-id': randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const data: unknown = await response.json()
    assert.ok(data && typeof data === 'object' && !Array.isArray(data))
    assert.equal(
      response.status,
      status,
      path + ' ' + response.status + ' ' + ('code' in data ? String(data.code) : ''),
    )
    return data as JsonRecord
  }
}

function profileBody(vendorEndpoint: string) {
  return {
    profileKey: QA_IC_AI_PROFILE,
    purpose: 'text.generate',
    displayName: 'QA IC AI 百炼回环',
    config: {
      provider: 'bailian',
      modelId: QA_IC_AI_MODEL,
      credentialAlias: QA_IC_AI_CREDENTIAL,
      capabilities: ['text.generate'],
      parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
      providerOptions: { endpoint: vendorEndpoint, timeoutMs: 5000 },
    },
  }
}

export async function publishProfile(input: {
  readonly setup: QaLoadSetup
  readonly group: SyntheticGroup
  readonly admin: AdminKey
  readonly vendorEndpoint: string
  readonly vendorSecret: string
}) {
  const post = adminPost({ setup: input.setup, group: input.group, admin: input.admin })
  await post(
    'credentials',
    {
      alias: QA_IC_AI_CREDENTIAL,
      provider: 'bailian',
      mode: 'encrypted',
      secret: input.vendorSecret,
    },
    201,
  )
  await post('profiles', profileBody(input.vendorEndpoint), 201)
  await post('profiles/' + QA_IC_AI_PROFILE + '/publish', {}, 201)
  const authorize = async (state: 'active' | 'revoked') => {
    await post('profiles/' + QA_IC_AI_PROFILE + '/authorization', { state })
  }
  await authorize('active')
  async function publishPromptFallback() {
    const base = profileBody(input.vendorEndpoint)
    const profileKey = QA_IC_AI_PROFILE + '-prompt'
    const chatModes = {
      api: 'chat.completions',
      nativeTools: true,
      strictJsonSchema: true,
      jsonSchema: false,
      promptJson: true,
      evidence: '本地回环',
      limitations: '无普通 Schema',
    }
    await post('profiles', { ...base, profileKey, config: { ...base.config, chatModes } }, 201)
    await post('profiles/' + profileKey + '/publish', {}, 201)
    await post('profiles/' + profileKey + '/authorization', { state: 'active' })
    return profileKey
  }
  return { authorize, publishPromptFallback }
}

export async function configureRuntimeBudget(s: QaLoadSetup, group: SyntheticGroup): Promise<void> {
  await configureTestModelBudget(s.urls.businessApi, group.account, {
    entitlementId: seededOpeningId(s.context, group),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: QA_IC_AI_MODEL,
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
}

export async function platformUsageDetail(
  s: QaLoadSetup,
  group: SyntheticGroup,
  usageId: string,
): Promise<JsonRecord> {
  const { manifest, runtimeSecrets } = s.context
  const { token } = signActorToken({
    manifest,
    runtimeSecrets,
    actor: 'primary',
    actorId: group.account.userId,
    ownerNamespace: group.namespace,
    scope: 'platform.probe model.read',
  })
  const response = await fetch(s.urls.platformApi + '/v1/usage/' + encodeURIComponent(usageId) + '/detail', {
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
    headers: {
      authorization: 'Bearer ' + token,
      'x-tenant-id': manifest.identity.tenantId,
      'x-actor-id': group.account.userId,
      'x-namespace': group.namespace,
      'x-trace-id': randomUUID(),
    },
  })
  const data: unknown = await response.json()
  assert.equal(response.status, 200, '读取中台用量失败 ' + JSON.stringify(data))
  assert.ok(data && typeof data === 'object' && !Array.isArray(data))
  return data as JsonRecord
}
