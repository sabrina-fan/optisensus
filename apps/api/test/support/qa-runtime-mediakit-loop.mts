import { seededOpeningId } from './qa-load-pricing.mts'
import { secretValuesOf } from '../../../../tools/dev/integration/safety.mts'
import { configureTestModelBudget } from './model-budget-test-api.mts'
import { randomBytes, generateKeyPairSync, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { readFile, rm } from 'node:fs/promises'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import type { TestContext } from 'node:test'
import { prepareBatch, loadBatch } from '../../../../tools/dev/integration/prepare-ops.mts'
import { stopComposeProject } from '../../../../tools/dev/integration/compose.mts'
import { buildPlatformApiEnv, buildBusinessApiEnv } from '../../../../tools/dev/integration/service-env.mts'
import { startManagedService } from '../../../../tools/dev/integration/process-runner.mts'
import { signActorToken } from '../../../../tools/dev/integration/identity-token.mts'
import { defaultRuntimeRoot } from './qa-load-environment-setup.mts'
import { startQaLoadGateway } from './qa-load-gateway.mts'
import { createApiClient } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createNamedProject, type SyntheticGroup } from './projects-http-flow.mts'

const root = resolve(import.meta.dirname, '../../../..')
const runtimeRoot = defaultRuntimeRoot(root)
export const purposes = {
  'detect-voice-activity': 'speech.vad',
  'separate-voice': 'audio.separation',
  'video-depth': 'vision.depth',
} as const
export type Kind = keyof typeof purposes
export const profile = (kind: Kind) => 'mk-' + kind
const provider = 'volcengine-mediakit'

async function setup(t: TestContext) {
  const runId = 'mkloop-' + randomBytes(6).toString('hex')
  const workspace = resolve(root, '.cache/mk', runId)
  const cleanup: Array<() => Promise<unknown>> = []
  t.after(async () => {
    try {
      for (const fn of cleanup.reverse()) await fn()
    } finally {
      await stopComposeProject(runId)
      await rm(workspace, { recursive: true, force: true })
    }
  })
  await prepareBatch({ runId, workspace, repoRoot: root, runtimeRoot, target: 'local-synthetic' })
  const ctx = await loadBatch(runId, workspace)
  const target = { ...ctx, ports: ctx.state.ports, databaseName: ctx.state.databaseName }
  const platform = 'http://127.0.0.1:' + target.ports.platformApi
  const business = 'http://127.0.0.1:' + target.ports.businessApi
  const gateway = await startQaLoadGateway({
    routes: [],
    fallback: platform,
    tlsDir: resolve(workspace, 'tls'),
  })
  cleanup.push(() => gateway.close())
  const certs = getCACertificates('default')
  setDefaultCACertificates([...certs, await readFile(gateway.caPath, 'utf8')])
  cleanup.push(async () => setDefaultCACertificates(certs))
  return { ctx, target, platform, business, gateway, cleanup }
}
type Setup = Awaited<ReturnType<typeof setup>>
async function start(s: Setup) {
  const admin = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const env = {
    ...buildPlatformApiEnv(s.target),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    PLATFORM_CAPACITY_POLICY: '',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '1048576',
    PLATFORM_STORAGE_MAX_OBJECT_BYTES: '67108864',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES:
      'video/mp4,video/x-msvideo,audio/wav,application/octet-stream,image/png,image/jpeg',
    PLATFORM_API_TRUST_PROXY: 'true',
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_MODEL_CREDENTIAL_KEY: randomBytes(32).toString('hex'),
    PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: admin.publicKey,
    PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: 'mk-admin',
    NODE_EXTRA_CA_CERTS: s.gateway.caPath,
  }
  const boot = () =>
    startManagedService({
      name: 'platform',
      secrets: [...secretValuesOf(s.ctx.secrets, s.ctx.runtimeSecrets), env.PLATFORM_MODEL_CREDENTIAL_KEY],
      cwd: runtimeRoot,
      args: [resolve(runtimeRoot, 'platform/api/dist/main.js')],
      env,
      timeoutMs: 20000,
      ready: async () =>
        (
          await fetch(s.platform + '/health', {
            headers: { 'x-trace-id': randomUUID() },
            signal: AbortSignal.timeout(1500),
          }).catch(() => null)
        )?.ok === true,
    })
  let server = await boot()
  s.cleanup.push(() => server.stop())
  await startBusiness(s)
  return {
    key: admin.privateKey,
    restart: async () => {
      await server.stop()
      server = await boot()
    },
  }
}
async function identity(s: Setup) {
  const scope = s.ctx.state.scopes.find((x) => x.identityKey === 'ic' && x.workbench === 'ic')
  if (!scope) throw Error('fixture')
  const client = createApiClient(s.business)
  const response = await client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: scope.email, password: s.ctx.secrets.identityPasswords.ic },
  })
  if (response.status !== 200) throw Error('login')
  const group: SyntheticGroup = {
    account: { email: scope.email, userId: scope.userId, cookie: client.sessionFrom(response).cookie },
    namespace: scope.ownerNamespace,
    workspaceId: scope.workspaceId,
    workbench: 'ic',
  }
  const { manifest, secrets, runtimeSecrets } = s.ctx
  const { primary, issuer, audience, tenantId, environment } = manifest.identity
  const ctx: FlowContext = {
    client,
    authUrl: '',
    identityUrl: '',
    identity: {
      keyId: primary.keyId,
      issuer,
      audience,
      tenantId,
      environment,
      clientId: primary.clientId,
      ownerNamespace: group.namespace,
      scope: 'platform.probe',
    },
    probes: [],
    output: () => '',
    adminToken: secrets.adminToken,
    sessionSecret: secrets.sessionSecret,
    privatePem: runtimeSecrets.primaryPrivateKeyPem,
  }
  const project = await createNamedProject(ctx, group, '合成回环')
  return { ctx, group, project }
}
function control(s: Setup, group: SyntheticGroup, key: string) {
  return async (path: string, body: unknown, status = 201) => {
    const { manifest, runtimeSecrets } = s.ctx
    const ownerNamespace = group.namespace,
      actorId = group.account.userId
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      ownerNamespace,
      actorId,
      actor: 'primary',
      scope: 'model.admin',
      clientId: 'mk-admin',
      keyId: 'model-admin-primary',
      signingKeyPem: key,
    })
    const response = await fetch(s.gateway.url + '/v1/models/' + path, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + token,
        'x-trace-id': randomUUID(),
        'x-tenant-id': manifest.identity.tenantId,
        'x-actor-id': actorId,
        'x-namespace': ownerNamespace,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    })
    const data = (await response.json()) as { code?: string }
    if (response.status !== status)
      throw Error('control ' + path + ' ' + response.status + ' ' + String(data.code))
  }
}
export async function loop(t: TestContext, endpoint: string, secret: string) {
  const s = await setup(t)
  const { key, restart } = await start(s)
  const user = await identity(s)
  const post = control(s, user.group, key)
  const alias = 'mk-synthetic'
  await post('credentials', { alias, provider, mode: 'encrypted', secret })
  for (const [modelId, purpose] of Object.entries(purposes)) {
    await configureTestModelBudget(s.business, user.group.account, {
      workbench: 'ic',
      entitlementId: seededOpeningId(s.ctx, user.group),
      workspaceId: user.group.workspaceId,
      model: modelId,
      operation: purpose,
      terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
    })
    const profileKey = profile(modelId as Kind)
    const config = {
      provider,
      modelId,
      credentialAlias: alias,
      capabilities: [purpose],
      parameters: {},
      providerOptions: { endpoint, inputMode: 'signed-url', mediaOrigins: [endpoint] },
    }
    await post('profiles', { profileKey, purpose, config })
    await post('profiles/' + profileKey + '/publish', {})
    await post('profiles/' + profileKey + '/authorization', { state: 'active' }, 200)
  }
  return { ...user, post, restart, origin: s.gateway.url, business: s.business }
}

async function startBusiness(s: Setup) {
  const apiEnv = {
    ...buildBusinessApiEnv(s.target),
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny',
    TC_PLATFORM_BASE_URL: s.gateway.url,
    NODE_EXTRA_CA_CERTS: s.gateway.caPath,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_DEPTH_PYTHON:
      process.env.OPTISENSUS_DEPTH_PYTHON ??
      resolve(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'),
  }
  const api = await startManagedService({
    name: 'business',
    secrets: secretValuesOf(s.ctx.secrets, s.ctx.runtimeSecrets),
    cwd: resolve(root, 'apps/api'),
    args: ['--conditions=production', resolve(root, 'apps/api/dist/main.js')],
    env: apiEnv,
    timeoutMs: 25000,
    ready: async () =>
      (await fetch(s.business + '/health', { signal: AbortSignal.timeout(1500) }).catch(() => null))?.ok ===
      true,
  })
  s.cleanup.push(() => api.stop())
  Object.assign(process.env, apiEnv)
}
