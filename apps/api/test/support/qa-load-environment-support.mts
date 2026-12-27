import { readFile } from 'node:fs/promises'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { resolve } from 'node:path'
import type { ManagedService } from '../../../../tools/dev/integration/process-runner.mts'
import type { BatchContext } from '../../../../tools/dev/integration/prepare-ops.mts'
import { startManagedService } from '../../../../tools/dev/integration/process-runner.mts'
import {
  buildBusinessApiEnv,
  buildPlatformApiEnv,
  buildWorkerEnv,
} from '../../../../tools/dev/integration/service-env.mts'
import { secretValuesOf } from '../../../../tools/dev/integration/safety.mts'
import { freePort } from '../../../../tools/dev/services-harness.mts'
import { RuntimeDb } from '../../../../infrastructure/database/support/qa-load-runtime-db.mts'
import { configureLoadModels } from './qa-load-pricing.mts'
import { createApiClient } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { chromiumPathForTests } from './hypit-fixtures.mts'
import { reaperFor } from './qa-load-reaper.mts'
import { seedBookTranscription, seedLProfiles } from './mp-005-l-fixtures.mts'
import type { QaLoadGateway } from './qa-load-gateway.mts'
import { startQaLoadGateway } from './qa-load-gateway.mts'
import type { QaLoadDirs, QaLoadEnvironmentOptions } from './qa-load-environment-types.mts'
import type { QaLoadSetup } from './qa-load-environment-setup.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type QaLoadServices = {
  gateway: QaLoadGateway
  baseEnv: Record<string, string>
  secrets: string[]
  runtimeDb: RuntimeDb
  groups: { cy: SyntheticGroup; ic: SyntheticGroup }
  ctx: FlowContext
}

export type PlatformRuntimeOverrides = { platformPolicy?: string; executionTimeoutMs?: string }

type OptionValue<T> = T | ((context: BatchContext) => T)

function resolveOption<T>(value: OptionValue<T> | undefined, context: BatchContext): T | undefined {
  return typeof value === 'function' ? (value as (context: BatchContext) => T)(context) : value
}

async function signIn(baseUrl: string, email: string, password: string): Promise<string> {
  const client = createApiClient(baseUrl)
  const response = await client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password },
  })
  if (response.status !== 200) {
    throw new Error(`合成身份登录失败：${response.status} ${response.text.slice(0, 200)}`)
  }
  return client.sessionFrom(response).cookie
}

async function fixtureGroup(
  context: BatchContext,
  businessApiUrl: string,
  identityKey: 'cy' | 'ic',
): Promise<SyntheticGroup> {
  const scope = context.state.scopes.find(
    (item) => item.identityKey === identityKey && item.workbench === identityKey,
  )
  if (scope === undefined) throw new Error(`缺少合成身份夹具 ${identityKey}`)
  const password = context.secrets.identityPasswords[identityKey]
  const cookie = await signIn(businessApiUrl, scope.email, password)
  return {
    account: { email: scope.email, userId: scope.userId, cookie },
    workspaceId: scope.workspaceId,
    namespace: scope.ownerNamespace,
    workbench: identityKey,
  }
}

function batchTarget(context: BatchContext) {
  return {
    runId: context.runId,
    workspace: context.workspace,
    databaseName: context.state.databaseName,
    ports: context.state.ports,
    secrets: context.secrets,
    manifest: context.manifest,
    runtimeSecrets: context.runtimeSecrets,
  }
}

function businessBaseEnv(
  context: BatchContext,
  dirs: QaLoadDirs,
  gatewayUrl: string,
  caPath: string,
  overrides: Record<string, string>,
): Record<string, string> {
  return {
    ...buildBusinessApiEnv(batchTarget(context)),
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny',
    TC_PLATFORM_BASE_URL: gatewayUrl,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_RENDER_FFMPEG: 'ffmpeg',
    OPTISENSUS_RENDER_FFPROBE: 'ffprobe',
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
    OPTISENSUS_CREATION_CAS_ROOT: dirs.cas,
    OPTISENSUS_CREATION_WORK_ROOT: dirs.work,
    OPTISENSUS_PREVIEW_CACHE_DIR: dirs.previewCache,
    OPTISENSUS_PREVIEW_WAIT_MS: '30000',
    OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: '0',
    TMPDIR: dirs.businessTmp,
    NODE_EXTRA_CA_CERTS: caPath,
    ...overrides,
  }
}

type PlatformEnvOptions = {
  platformEntry?: string
  platformPolicy?: string
  executionTimeoutMs?: string
  partSizeBytes?: number
  maxObjectBytes?: number
  platformEnv?: OptionValue<Record<string, string>>
  extraServiceClients?: OptionValue<readonly unknown[]>
}

function platformEnvOf(context: BatchContext, options: PlatformEnvOptions): Record<string, string> {
  const base = buildPlatformApiEnv(batchTarget(context))
  const clients = JSON.parse(base.PLATFORM_SERVICE_JWT_CLIENTS ?? '[]') as unknown[]
  const extraClients = resolveOption(options.extraServiceClients, context) ?? []
  const overrides = resolveOption(options.platformEnv, context) ?? {}
  return {
    ...base,
    PLATFORM_SERVICE_JWT_CLIENTS: JSON.stringify([...clients, ...extraClients, reaperFor(context).grant]),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    PLATFORM_STORAGE_PART_SIZE_BYTES: String(options.partSizeBytes ?? 1024 * 1024),
    PLATFORM_STORAGE_MAX_OBJECT_BYTES: String(options.maxObjectBytes ?? 1024 * 1024 * 1024),
    PLATFORM_EXECUTION_TIMEOUT_MS: options.executionTimeoutMs ?? '60000',
    PLATFORM_CAPACITY_POLICY: options.platformPolicy ?? '',
    PLATFORM_API_TRUST_PROXY: 'true',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES:
      'image/png,image/jpeg,video/mp4,video/webm,video/x-msvideo,audio/mpeg,audio/wav,application/octet-stream,text/plain,application/json,application/pdf,application/x-subrip,application/zip',
    ...overrides,
  }
}

function workerEnvOf(context: BatchContext, caPath: string): Record<string, string> {
  return {
    ...buildWorkerEnv(batchTarget(context)),
    // The synthetic HTTPS gateway binds only to the loopback interface.
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_WORKER_TOOL_TIMEOUT_MS: '15000',
    PLATFORM_WORKER_JOB_TIMEOUT_MS: '60000',
    PLATFORM_WORKER_MAX_TEMP_BYTES: String(256 * 1024 * 1024),
    NODE_EXTRA_CA_CERTS: caPath,
  }
}

async function serviceReady(url: string, headers: Record<string, string> = {}): Promise<boolean> {
  try {
    const response = await fetch(url, { headers })
    return response.ok
  } catch {
    return false
  }
}

function flowContextOf(context: BatchContext, businessUrl: string, group: SyntheticGroup): FlowContext {
  const primary = context.manifest.identity.primary
  return {
    client: createApiClient(businessUrl),
    authUrl: '',
    identityUrl: '',
    identity: {
      keyId: primary.keyId,
      issuer: context.manifest.identity.issuer,
      audience: context.manifest.identity.audience,
      clientId: primary.clientId,
      environment: context.manifest.identity.environment,
      tenantId: context.manifest.identity.tenantId,
      ownerNamespace: group.namespace,
      scope: 'platform.probe',
    },
    probes: [],
    output: () => '',
    adminToken: context.secrets.adminToken,
    sessionSecret: context.secrets.sessionSecret,
    privatePem: context.runtimeSecrets.primaryPrivateKeyPem,
  }
}

async function startGateway(setup: QaLoadSetup): Promise<QaLoadGateway> {
  const gateway = await startQaLoadGateway({
    routes: [
      { prefix: '/v1/models/', target: setup.provider.url },
      { prefix: '/v1/speech/', target: setup.provider.url },
      { prefix: '/v1/usage/', target: setup.provider.url },
    ],
    fallback: setup.urls.platformApi,
    tlsDir: resolve(setup.workspace, 'tls'),
  })
  setup.urls.gateway = gateway.url
  const gatewayCa = await readFile(gateway.caPath, 'utf8')
  setDefaultCACertificates([...getCACertificates('default'), gatewayCa])
  return gateway
}

async function startWorker(
  setup: QaLoadSetup,
  gateway: QaLoadGateway,
  managed: Map<string, ManagedService>,
  secrets: string[],
): Promise<void> {
  const worker = await startManagedService({
    name: 'platform-worker',
    args: [resolve(setup.runtimeRoot, 'platform/workers/media/dist/main.js')],
    cwd: setup.runtimeRoot,
    env: workerEnvOf(setup.context, gateway.caPath),
    ready: async () =>
      serviceReady(`${setup.urls.platformWorker}/health`, {
        'x-platform-worker-token': setup.context.secrets.workerToken,
      }),
    timeoutMs: 30000,
    secrets,
  })
  managed.set('worker', worker)
}

async function startPlatformApi(
  setup: QaLoadSetup,
  options: PlatformEnvOptions,
  managed: Map<string, ManagedService>,
  secrets: string[],
): Promise<void> {
  const platformApi = await startManagedService({
    name: 'platform-api',
    args: [resolve(setup.runtimeRoot, options.platformEntry ?? 'platform/api/dist/main.js')],
    cwd: setup.runtimeRoot,
    env: platformEnvOf(setup.context, options),
    ready: () =>
      serviceReady(`${setup.urls.platformApi}/ready`, {
        'x-trace-id': '11111111-1111-4111-8111-111111111111',
      }),
    timeoutMs: 30000,
    secrets,
  })
  managed.set('platformApi', platformApi)
}

async function startBusinessApi(
  setup: QaLoadSetup,
  baseEnv: Record<string, string>,
  managed: Map<string, ManagedService>,
  secrets: string[],
): Promise<void> {
  const businessApi = await startManagedService({
    name: 'business-api',
    args: ['--conditions=production', resolve(setup.repoRoot, 'apps/api/dist/main.js')],
    cwd: resolve(setup.repoRoot, 'apps/api'),
    env: baseEnv,
    ready: () => serviceReady(`${setup.urls.businessApi}/health`),
    timeoutMs: 30000,
    secrets,
  })
  managed.set('businessApi', businessApi)
}

export async function startQaLoadServices(
  setup: QaLoadSetup,
  options: QaLoadEnvironmentOptions,
  managed: Map<string, ManagedService>,
): Promise<QaLoadServices> {
  let gateway: QaLoadGateway | undefined
  let runtimeDb: RuntimeDb | undefined
  try {
    gateway = await startGateway(setup)
    const baseEnv = businessBaseEnv(
      setup.context,
      setup.dirs,
      gateway.url,
      gateway.caPath,
      options.businessEnv ?? {},
    )
    const serviceSecrets = resolveOption(options.serviceSecrets, setup.context) ?? []
    const secrets = secretValuesOf(
      setup.context.secrets,
      setup.context.runtimeSecrets,
      resolveOption(options.platformEnv, setup.context),
      resolveOption(options.extraServiceClients, setup.context),
      serviceSecrets,
    )
    await startWorker(setup, gateway, managed, secrets)
    await startPlatformApi(setup, options, managed, secrets)
    await startBusinessApi(setup, baseEnv, managed, secrets)
    runtimeDb = await RuntimeDb.connect(setup.context.runtimeSecrets.runtimeUrl)
    const cy = await fixtureGroup(setup.context, setup.urls.businessApi, 'cy')
    const ic = await fixtureGroup(setup.context, setup.urls.businessApi, 'ic')
    const ctx = flowContextOf(setup.context, setup.urls.businessApi, cy)
    seedBookTranscription(setup.simulator, cy.namespace)
    seedLProfiles(setup.simulator, cy.namespace)
    seedLProfiles(setup.simulator, ic.namespace)
    await configureLoadModels(setup.urls.businessApi, cy, 'speech.transcribe', ['transcription-default'])
    await configureLoadModels(setup.urls.businessApi, ic, 'vision.depth', ['depth-track', 'depth-async'])
    return { gateway, baseEnv, secrets, runtimeDb, groups: { cy, ic }, ctx }
  } catch (error) {
    await stopManagedServices(managed)
    await runtimeDb?.close().catch(() => undefined)
    await gateway?.close().catch(() => undefined)
    throw error
  }
}

export async function stopManagedServices(managed: Map<string, ManagedService>): Promise<void> {
  for (const name of [...managed.keys()].reverse()) {
    const service = managed.get(name)
    managed.delete(name)
    await service?.stop().catch(() => undefined)
  }
}

export async function stopManagedService(managed: Map<string, ManagedService>, name: string): Promise<void> {
  const service = managed.get(name)
  if (service === undefined) return
  managed.delete(name)
  await service.stop().catch(() => undefined)
}

export async function startExtraBusinessApi(
  setup: QaLoadSetup,
  baseEnv: Record<string, string>,
  managed: Map<string, ManagedService>,
  input: { overrides: Record<string, string>; name: string },
): Promise<{ name: string; port: number; base: string }> {
  const port = await freePort()
  const extra = await startManagedService({
    name: input.name,
    args: ['--conditions=production', resolve(setup.repoRoot, 'apps/api/dist/main.js')],
    cwd: resolve(setup.repoRoot, 'apps/api'),
    env: { ...baseEnv, OPTISENSUS_API_PORT: String(port), ...input.overrides },
    ready: () => serviceReady(`http://127.0.0.1:${port}/health`),
    timeoutMs: 30000,
    secrets: secretValuesOf(setup.context.secrets, setup.context.runtimeSecrets),
  })
  managed.set(input.name, extra)
  return { name: input.name, port, base: `http://127.0.0.1:${port}` }
}

export async function restartPlatformApi(
  setup: QaLoadSetup,
  managed: Map<string, ManagedService>,
  secrets: string[],
  platformOptions: QaLoadEnvironmentOptions = {},
  overrides: PlatformRuntimeOverrides = {},
): Promise<void> {
  const existing = managed.get('platformApi')
  managed.delete('platformApi')
  await existing?.stop().catch(() => undefined)
  const restarted = await startManagedService({
    name: 'platform-api',
    args: [resolve(setup.runtimeRoot, platformOptions.platformEntry ?? 'platform/api/dist/main.js')],
    cwd: setup.runtimeRoot,
    env: platformEnvOf(setup.context, {
      ...platformOptions,
      ...(overrides.platformPolicy === undefined ? {} : { platformPolicy: overrides.platformPolicy }),
      ...(overrides.executionTimeoutMs === undefined
        ? {}
        : { executionTimeoutMs: overrides.executionTimeoutMs }),
    }),
    ready: () =>
      serviceReady(`${setup.urls.platformApi}/ready`, {
        'x-trace-id': '11111111-1111-4111-8111-111111111111',
      }),
    timeoutMs: 30000,
    secrets,
  })
  managed.set('platformApi', restarted)
}

export async function disposeQaLoadSetup(
  setup: QaLoadSetup,
  services: QaLoadServices,
  managed: Map<string, ManagedService>,
): Promise<void> {
  await stopManagedServices(managed)
  await services.gateway.close().catch(() => undefined)
  await setup.provider.close().catch(() => undefined)
  await setup.simulator.close().catch(() => undefined)
  await services.runtimeDb.close().catch(() => undefined)
}

export async function closeSetupResources(setup: QaLoadSetup): Promise<void> {
  await setup.provider.close().catch(() => undefined)
  await setup.simulator.close().catch(() => undefined)
}
