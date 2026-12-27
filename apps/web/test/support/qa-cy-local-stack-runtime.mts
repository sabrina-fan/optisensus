import { bindWebApi } from './platform-admin-web.ts'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import { root } from './identity-fixtures.mts'
import type { BatchSecrets, BatchState } from '../../../../tools/dev/integration/batch-state.mts'
import { stopComposeProject } from '../../../../tools/dev/integration/compose.mts'
import { loadBatch, prepareBatch } from '../../../../tools/dev/integration/prepare-ops.mts'
import type { RuntimeManifest, RuntimeSecrets } from '../../../../tools/dev/integration/runtime-files.mts'
import {
  buildBusinessApiEnv,
  buildPlatformApiEnv,
  buildWebEnv,
  buildWorkerEnv,
  type ServiceTarget,
} from '../../../../tools/dev/integration/service-env.mts'
import { FULL_SERVICE_SCOPE } from '../../../../tools/dev/integration/identity-token.mts'
import { ensureLocalStackCerts, type LocalStackCerts } from './qa-cy-local-stack-certs.mts'
import { cleanupFactsFor, storageFactsFor, waitHealthy } from './qa-cy-local-stack-files.mts'
import {
  createModelAdminClient,
  createPlatformClients,
  seedModelGateway,
  type ModelAdminClient,
} from './qa-cy-local-stack-platform.mts'
import { createProviderServer } from './qa-cy-local-stack-provider.mts'
import { createLocalProxy, type FailState } from './qa-cy-local-stack-proxy.mts'
import {
  runtimeRootDefault,
  type LocalStack,
  type LocalStackOptions,
  type ProxyLogEntry,
} from './qa-cy-local-stack-types.mts'

type ResolvedOptions = LocalStackOptions & { keepWorkspaceOnClose: boolean }

type LocalStackSetup = {
  runId: string
  workspace: string
  runtimeRoot: string
  options: ResolvedOptions
  target: ServiceTarget
  state: BatchState
  secrets: BatchSecrets
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  certs: LocalStackCerts
  logDir: string
}

type ManagedChild = { name: string; child: ChildProcess }
type ProviderRuntime = Awaited<ReturnType<typeof createProviderServer>>
type ProxyRuntime = Awaited<ReturnType<typeof createLocalProxy>>

type StackRuntime = {
  provider: ProviderRuntime
  proxy: ProxyRuntime
  proxyLogs: ProxyLogEntry[]
  failState: FailState
  admin: ModelAdminClient
  children: ManagedChild[]
}

async function prepareLocalStack(options: LocalStackOptions & { runId: string }): Promise<LocalStackSetup> {
  const runtimeRoot = options.runtimeRoot ?? process.env.OPTISENSUS_RUNTIME_ROOT ?? runtimeRootDefault
  const { runId } = options
  const workspace = resolve(root, '.cache/qa-cy-r2', runId)
  await prepareBatch({ runId, workspace, repoRoot: root, runtimeRoot, target: 'local-synthetic' })
  const resolvedOptions: ResolvedOptions = {
    ...options,
    keepWorkspaceOnClose: options.keepWorkspaceOnClose ?? process.env.QA_CY_KEEP_WORKSPACE === '1',
  }
  const context = await loadBatch(runId, workspace)
  const { state, secrets, manifest, runtimeSecrets } = context
  const target: ServiceTarget = {
    runId,
    workspace,
    databaseName: state.databaseName,
    ports: state.ports,
    secrets,
    manifest,
    runtimeSecrets,
  }
  const logDir = resolve(workspace, 'logs')
  await mkdir(logDir, { recursive: true })
  await mkdir(resolve(workspace, 'worker-work'), { recursive: true })
  await mkdir(resolve(workspace, 'preview-cache'), { recursive: true })
  const certs = await ensureLocalStackCerts(resolve(workspace, 'certs'))
  setDefaultCACertificates([...getCACertificates('default'), certs.caPem])
  return {
    runId,
    workspace,
    runtimeRoot,
    options: resolvedOptions,
    target,
    state,
    secrets,
    manifest,
    runtimeSecrets,
    certs,
    logDir,
  }
}

function platformApiEnv(setup: LocalStackSetup, adminPublic: string): Record<string, string> {
  return {
    ...buildPlatformApiEnv(setup.target),
    ...((setup.options.speech || setup.options.video) && { NODE_EXTRA_CA_CERTS: setup.certs.caPath }),
    PLATFORM_EXECUTION_DISPATCH: 'inline',
    // 合成模型提供方与素材代理均由该测试批次在回环接口启动。
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    PLATFORM_API_TRUST_PROXY: 'true',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '1048576',
    PLATFORM_STORAGE_MAX_OBJECT_BYTES: '1073741824',
    PLATFORM_STORAGE_ALLOWED_CONTENT_TYPES:
      'image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,audio/mp4,application/pdf,application/octet-stream,application/json,application/zip,application/x-subrip,text/plain,text/vtt',
    PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: adminPublic,
    PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: 'qacy-model-admin',
    PLATFORM_MODEL_ADMIN_JWT_KEY_ID: 'qacy-model-admin-key-1',
    PLATFORM_MODEL_ADMIN_JWT_ENVIRONMENT: setup.manifest.identity.environment,
    PLATFORM_MODEL_ADMIN_JWT_TENANT_ID: setup.manifest.identity.tenantId,
    PLATFORM_MODEL_ADMIN_JWT_CATALOG_CLIENT_ID: setup.manifest.identity.primary.clientId,
  }
}

function businessApiEnv(setup: LocalStackSetup, tlsProxyBase: string): Record<string, string> {
  return {
    ...buildBusinessApiEnv(setup.target),
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny',
    TC_PLATFORM_BASE_URL: tlsProxyBase,
    TC_PLATFORM_READY_TIMEOUT_MS: '5000',
    TC_PLATFORM_REQUEST_TIMEOUT_MS: '120000',
    OPTISENSUS_SERVICE_JWT_SCOPE: FULL_SERVICE_SCOPE,
    OPTISENSUS_SERVICE_JWT_MAX_TTL_SECONDS: '60',
    NODE_EXTRA_CA_CERTS: setup.certs.caPath,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
    OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
    OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    OPTISENSUS_PREVIEW_CACHE_DIR: resolve(setup.workspace, 'preview-cache'),
    OPTISENSUS_PREVIEW_WAIT_MS: '15000',
    OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS: '60',
    OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: '3600',
  }
}

function spawnService(input: {
  children: ManagedChild[]
  logDir: string
  name: string
  entry: string
  cwd: string
  env: Record<string, string>
}): void {
  const { children, logDir, name, entry, cwd, env } = input
  const logFd = openSync(join(logDir, `${name}.log`), 'a')
  const inherited: Record<string, string> = {}
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL']) {
    const value = process.env[key]
    if (value !== undefined) inherited[key] = value
  }
  const child = spawn(process.execPath, [entry], {
    cwd,
    env: { ...inherited, NODE_ENV: 'test', ...env },
    stdio: ['ignore', logFd, logFd],
  })
  closeSync(logFd)
  children.push({ name, child })
}

function spawnStackServices(setup: LocalStackSetup, runtime: StackRuntime): void {
  const children = runtime.children
  const { runtimeRoot, target } = setup
  spawnService({
    children,
    logDir: setup.logDir,
    name: 'platformApi',
    entry: resolve(runtimeRoot, 'platform/api/dist/main.js'),
    cwd: runtimeRoot,
    env: platformApiEnv(setup, runtime.admin.publicPem),
  })
  spawnService({
    children,
    logDir: setup.logDir,
    name: 'platformWorker',
    entry: resolve(runtimeRoot, 'platform/workers/media/dist/main.js'),
    cwd: runtimeRoot,
    env: {
      ...buildWorkerEnv(target),
      // 此合成批次的媒体代理只监听回环地址。
      PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
      NODE_EXTRA_CA_CERTS: setup.certs.caPath,
    },
  })
  spawnService({
    children,
    logDir: setup.logDir,
    name: 'businessApi',
    entry: resolve(root, 'apps/api/dist/main.js'),
    cwd: resolve(root, 'apps/api'),
    env: businessApiEnv(setup, runtime.proxy.url),
  })
  if (setup.options.speech || setup.options.video) return
  spawnService({
    children,
    logDir: setup.logDir,
    name: 'web',
    entry: resolve(root, 'apps/web/scripts/start.mts'),
    cwd: resolve(root, 'apps/web'),
    env: buildWebEnv(target),
  })
}

async function startRuntime(setup: LocalStackSetup): Promise<StackRuntime> {
  const speech = setup.options.speech
  const proxyLogs: ProxyLogEntry[] = []
  const failState: FailState = { remaining: 0, speech }
  const tls = {
    cert: readFileSync(setup.certs.certPath),
    key: readFileSync(setup.certs.keyPath),
  }
  const proxy = await createLocalProxy({
    ...tls,
    platformApiPort: setup.state.ports.platformApi,
    logs: proxyLogs,
    failState,
  })
  const provider = await createProviderServer(
    speech && ((body) => speech.provider(body, proxy.url)),
    (speech || setup.options.video) && tls,
    setup.options.video,
  ).catch(async (error: unknown) => {
    await proxy.close()
    throw error
  })
  const admin = createModelAdminClient({ tlsProxyBase: proxy.url, manifest: setup.manifest })
  const runtime: StackRuntime = { provider, proxy, proxyLogs, failState, admin, children: [] }
  try {
    spawnStackServices(setup, runtime)
  } catch (error) {
    await stopServices(runtime)
    throw error
  }
  return runtime
}

function statusAcceptor(accepted: readonly string[]): (response: Response) => Promise<boolean> {
  return async (response: Response) => {
    const body = (await response.json()) as Record<string, unknown>
    return accepted.includes(String(body.status))
  }
}

async function waitStackHealthy(setup: LocalStackSetup): Promise<void> {
  const { state, secrets } = setup
  await waitHealthy(`http://127.0.0.1:${state.ports.platformApi}/health`, statusAcceptor(['ok']), 30000)
  await waitHealthy(
    `http://127.0.0.1:${state.ports.platformWorker}/health`,
    statusAcceptor(['ready', 'ok']),
    35000,
    { 'x-platform-worker-token': secrets.workerToken },
  )
  await waitHealthy(
    `http://127.0.0.1:${state.ports.businessApi}/health`,
    statusAcceptor(['ok', 'ready']),
    30000,
  )
  if (setup.options.speech || setup.options.video) return
  await waitHealthy(`http://127.0.0.1:${state.ports.web}/api/health`, () => true, 30000)
}

async function stopService({ child }: ManagedChild): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit', { signal: AbortSignal.timeout(10000) })
  child.kill('SIGTERM')
  const force = setTimeout(() => child.kill('SIGKILL'), 6000)
  try {
    await exited
  } finally {
    clearTimeout(force)
  }
}

async function stopServices(runtime: StackRuntime): Promise<void> {
  try {
    await Promise.all(runtime.children.map(stopService))
  } finally {
    await Promise.all([runtime.proxy.close(), runtime.provider.close()])
  }
}

async function teardownStack(setup: LocalStackSetup, runtime: StackRuntime): Promise<void> {
  try {
    await stopServices(runtime)
  } finally {
    await stopComposeProject(setup.runId)
  }
}

function createStop(setup: LocalStackSetup, runtime: StackRuntime): () => Promise<Record<string, unknown>> {
  let stopped = false
  return async (): Promise<Record<string, unknown>> => {
    if (stopped) return { alreadyStopped: true }
    stopped = true
    const before = await cleanupFactsFor(root, setup.workspace, setup.manifest).catch(() => ({}))
    try {
      await teardownStack(setup, runtime)
    } finally {
      if (setup.options.keepWorkspaceOnClose !== true) {
        await rm(setup.workspace, { recursive: true, force: true }).catch(() => undefined)
      }
    }
    const workspaceRemoved = !existsSync(setup.workspace)
    return {
      ...before,
      composeStopped: true,
      workspaceRemoved,
      workspaceRetained: !workspaceRemoved,
    }
  }
}

function assembleLocalStack(setup: LocalStackSetup, runtime: StackRuntime): LocalStack {
  const api = runtime.children.find(({ name }) => name === 'businessApi')
  if (!api) throw new Error('本地业务 API 未启动')
  const clients = createPlatformClients({
    platformApiBase: `http://127.0.0.1:${setup.state.ports.platformApi}`,
    manifest: setup.manifest,
    runtimeSecrets: setup.runtimeSecrets,
  })
  return {
    modelAdmin: runtime.admin,
    runId: setup.runId,
    workspace: setup.workspace,
    runtimeRoot: setup.runtimeRoot,
    platformApiBase: `http://127.0.0.1:${setup.state.ports.platformApi}`,
    apiBase: bindWebApi(setup.state.ports.businessApi, api.child),
    webBase: `http://127.0.0.1:${setup.state.ports.web}`,
    tlsProxyBase: runtime.proxy.url,
    providerBase: runtime.provider.url,
    caPath: setup.certs.caPath,
    ports: {
      platformApi: setup.state.ports.platformApi,
      platformWorker: setup.state.ports.platformWorker,
      businessApi: setup.state.ports.businessApi,
      web: setup.state.ports.web,
      proxy: runtime.proxy.port,
      provider: Number(new URL(runtime.provider.url).port),
    },
    secrets: setup.secrets,
    state: setup.state,
    manifest: setup.manifest,
    runtimeSecrets: setup.runtimeSecrets,
    proxyLogs: runtime.proxyLogs,
    providerLogs: runtime.provider.logs,
    failNextWriteComplete: () => {
      runtime.failState.remaining += 1
    },
    platformVersion: clients.platformVersion,
    platformInvocation: clients.platformInvocation,
    storageFacts: (expectedDigests = []) => storageFactsFor(setup.workspace, setup.manifest, expectedDigests),
    cleanupFacts: () => cleanupFactsFor(root, setup.workspace, setup.manifest),
    stop: createStop(setup, runtime),
  }
}

export async function startLocalStack(options: LocalStackOptions = {}): Promise<LocalStack> {
  const runId = options.runId ?? `qacy${randomBytes(4).toString('hex')}`
  assert.match(runId, /^[a-z0-9][a-z0-9-]{2,31}$/u)
  // 只有成功独占新工作目录的批次，才能在启动失败时清理对应资源。
  const parent = resolve(root, '.cache/qa-cy-r2')
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const workspace = resolve(parent, runId)
  await mkdir(workspace, { mode: 0o700 })
  let runtime: StackRuntime | undefined
  try {
    const setup = await prepareLocalStack({ ...options, runId })
    runtime = await startRuntime(setup)
    await waitStackHealthy(setup)
    await seedModelGateway(runtime.admin, runtime.provider.url, options.video ? [] : undefined)
    return assembleLocalStack(setup, runtime)
  } catch (error) {
    try {
      if (runtime) await stopServices(runtime)
    } finally {
      try {
        await stopComposeProject(runId)
      } finally {
        await rm(workspace, { recursive: true, force: true })
      }
    }
    throw error
  }
}
