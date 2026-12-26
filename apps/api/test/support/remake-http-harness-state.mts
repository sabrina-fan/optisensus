import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TestSpace } from '@optisensus/database'
import type { TestPostgres } from '../../../../infrastructure/database/support/container.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { assetsPath, createGroupProject, uploadNewAsset, type UploadedAsset } from './assets-http-flow.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import type { RemakeHarness, RemakeRequestOptions, RemakeScenario } from './remake-http-harness-types.mts'
import { syntheticVideo } from './remake-http-harness-assertions.mts'
import { startWorkerProcess, type WorkerProcess } from './worker-process.mts'
import { closeResources } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

type HarnessContext = {
  readonly simulator: Mp003Simulator
  readonly platform: AssetsPlatformStub
  readonly proxy: { readonly url: string; close: () => Promise<void> }
  readonly container: TestPostgres
  readonly space: TestSpace
  running: RunningProcess | undefined
  base: string
  readonly scenarios: Map<string, RemakeScenario>
  readonly workers: WorkerProcess[]
}

let ctx: HarnessContext

export function initializeHarness(context: HarnessContext): void {
  ctx = context
}

function permissionContext(): PermissionContext {
  return {
    client: createApiClient(ctx.base),
    authUrl: ctx.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: ctx.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => ctx.running?.output() ?? '',
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function baseEnv(): Record<string, string> {
  const env = ctx.space.runtimeEnv
  return {
    ...env,
    NODE_ENV: 'production',
    TC_PLATFORM_BASE_URL: ctx.proxy.url,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL!,
    OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL!,
    OPTISENSUS_CANVAS_DATABASE_URL: env.OPTISENSUS_CANVAS_DATABASE_URL!,
    OPTISENSUS_OBSERVABILITY_DATABASE_URL: env.OPTISENSUS_OBSERVABILITY_DATABASE_URL!,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
  }
}

function apiEnv(port: number): Record<string, string> {
  return {
    ...baseEnv(),
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
  }
}

function workerEnv(overrides: Readonly<Record<string, string>> = {}): Record<string, string> {
  return {
    ...baseEnv(),
    OPTISENSUS_WORKER_POLL_INTERVAL_MS: '50',
    OPTISENSUS_WORKER_LEASE_MS: '5000',
    OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '60000',
    OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '1000',
    ...overrides,
  }
}

async function startApi(): Promise<void> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({ ...process.env, ...apiEnv(port) }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '视频复刻 API',
  })
  ctx.running = started.running
  ctx.base = `http://127.0.0.1:${started.port}`
}

export async function startHarnessApi(): Promise<void> {
  await startApi()
}

export async function stopHarnessRunning(): Promise<void> {
  const running = ctx?.running
  if (running === undefined) return
  ctx.running = undefined
  await running.stop()
}

export type HarnessCleanup = {
  readonly simulator: Mp003Simulator
  readonly platform: AssetsPlatformStub
  readonly proxy: { close: () => Promise<void> }
  readonly container: TestPostgres
}

function harnessCleanup(resources?: HarnessCleanup): HarnessCleanup {
  if (resources !== undefined) return resources
  return {
    simulator: ctx.simulator,
    platform: ctx.platform,
    proxy: ctx.proxy,
    container: ctx.container,
  }
}

export async function closeHarness(resources?: HarnessCleanup): Promise<void> {
  const { simulator, platform, proxy, container } = harnessCleanup(resources)
  const workers = ctx?.workers === undefined ? [] : [...ctx.workers].reverse()
  if (ctx?.workers !== undefined) ctx.workers.length = 0
  await closeResources([
    ...workers.map((worker) => () => worker.stop({ timeoutMs: 8000 }).then(() => undefined)),
    () => ctx?.running?.stop(),
    () => proxy.close(),
    () => container.stop(),
    () => platform.close(),
    () => simulator.close(),
  ])
}

async function scenarioFor(label: string, workbench: 'ic' | 'cy' | 'jm'): Promise<RemakeScenario> {
  const key = `${workbench}:${label}`
  const existing = ctx.scenarios.get(key)
  if (existing) return existing
  const context = permissionContext()
  const group = await createSyntheticGroup(context, `remake-${label}`, workbench)
  const project = await createGroupProject(context, group, `复刻项目-${label}`)
  const created = { group, project }
  ctx.scenarios.set(key, created)
  return created
}

function remakePath(sc: RemakeScenario, workbench = sc.group.workbench, projectId = sc.project.id): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${workbench}/projects/${projectId}/remake-references`
}

async function request(
  sc: RemakeScenario,
  suffix: string,
  options: RemakeRequestOptions = {},
): Promise<ApiResponse> {
  const base = remakePath(sc, options.workbench, options.projectId)
  return createApiClient(ctx.base).request(`${base}${suffix}`, {
    method: options.method ?? 'GET',
    cookie: options.cookie ?? sc.group.account.cookie,
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

async function uploadVideo(
  sc: RemakeScenario,
  input: {
    fileName?: string
    contentType?: string
    name?: string
    bytes?: Buffer
    seed?: number
    assetId?: string
  } = {},
): Promise<UploadedAsset> {
  const bytes = input.bytes ?? syntheticVideo(input.seed ?? 1)
  const contentType = input.contentType ?? 'video/mp4'
  return uploadNewAsset(permissionContext(), sc.group, sc.project, {
    fileName: input.fileName ?? '参考片.mp4',
    contentType,
    bytes,
    name: input.name ?? '参考片',
    category: contentType.startsWith('video/') ? 'video' : 'image',
    purpose: 'reference',
    ...(input.assetId === undefined ? {} : { assetId: input.assetId }),
  })
}

async function replaceCurrentVersion(
  sc: RemakeScenario,
  assetId: string,
  candidateSha256: string,
): Promise<ApiResponse> {
  return permissionContext().client.request(`${assetsPath(sc.group, sc.project.id)}/${assetId}/replace`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { candidateSha256 },
  })
}

export function harnessFacade(
  simulator: Mp003Simulator,
  platform: AssetsPlatformStub,
  space: TestSpace,
): RemakeHarness {
  return {
    get base() {
      return ctx.base
    },
    simulator,
    platform,
    space,
    context: permissionContext,
    scenario: scenarioFor,
    uploadVideo,
    replaceCurrentVersion,
    request,
    importReference: (sc, body, options = {}) => request(sc, '', { method: 'POST', body, ...options }),
    listReferences: (sc, options = {}) => request(sc, '', options),
    getReference: (sc, referenceId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}`, options),
    createFrame: (sc, referenceId, body, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames`, { method: 'POST', body, ...options }),
    listFrames: (sc, referenceId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames`, options),
    getFrame: (sc, referenceId, frameId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames/${encodeURIComponent(frameId)}`, options),
    reconcileFrame: (sc, referenceId, frameId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames/${encodeURIComponent(frameId)}/reconcile`, {
        method: 'POST',
        ...options,
      }),
    output: () => ctx.running?.output() ?? '',
    startWorker: async (options = {}) => {
      const worker = await startWorkerProcess({
        env: workerEnv(options.env),
        ...(options.readyTimeoutMs === undefined ? {} : { readyTimeoutMs: options.readyTimeoutMs }),
      })
      ctx.workers.push(worker)
      return worker
    },
    stopWorker: async (worker) => {
      const target = worker ?? ctx.workers.at(-1)
      if (target === undefined) return
      const index = ctx.workers.indexOf(target)
      if (index >= 0) ctx.workers.splice(index, 1)
      await target.stop().catch(() => undefined)
    },
    restart: async () => {
      await ctx.running?.stop()
      await startApi()
    },
    close: () => closeHarness(),
  }
}
