import { startBrowserProxy } from './browser-proxy.mts'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import type { BatchSecrets, ServicePorts } from './batch-state.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import {
  buildBusinessApiEnv,
  buildBusinessWorkerEnv,
  buildPlatformApiEnv,
  buildWebEnv,
  buildWorkerEnv,
  serviceUrls,
  workerWorkDir,
  type ServiceTarget,
} from './service-env.mts'
import {
  startManagedService,
  terminateProcess,
  type ManagedService,
  type ProcessStopResult,
  type ServiceSpec,
  type StartMode,
} from './process-runner.mts'
import { requestJson } from './platform-http.mts'
import { IntegrationError, ensureDir, isRecord, secretValuesOf, type JsonRecord } from './safety.mts'
import { collectServiceChecks } from './service-checks.mts'

export type BatchServiceInput = {
  runId: string
  workspace: string
  runtimeRoot: string
  repoRoot: string
  databaseName: string
  ports: ServicePorts
  secrets: BatchSecrets
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  browserProxy?: boolean
  mode?: StartMode
}

export type StartedBatchServices = {
  closeProxy?: () => Promise<void>
  order: JsonRecord[]
  checks: JsonRecord
  urls: ReturnType<typeof serviceUrls>
  pids: Record<string, number>
  services: {
    platformApi: ManagedService
    platformWorker: ManagedService
    businessApi: ManagedService
    businessWorker: ManagedService
    web: ManagedService
  }
}

const CHECK_TIMEOUT_MS = 5000

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => {
        if (!Number.isSafeInteger(port) || port <= 0) {
          reject(new IntegrationError('PORT_ALLOC_FAILED', '无法分配本机测试端口'))
          return
        }
        resolvePort(port)
      })
    })
  })
}

export async function allocateServicePorts(used: Set<number>): Promise<ServicePorts> {
  const allocate = async (): Promise<number> => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const port = await freePort()
      if (!used.has(port)) {
        used.add(port)
        return port
      }
    }
    throw new IntegrationError('PORT_ALLOC_FAILED', '连续未能分配未占用的本机测试端口')
  }
  const platformApi = await allocate()
  const platformWorker = await allocate()
  const businessApi = await allocate()
  const web = await allocate()
  return { platformApi, platformWorker, businessApi, web }
}

async function healthy(url: string, path: string, headers?: Record<string, string>): Promise<boolean> {
  try {
    const response = await requestJson(`${url}${path}`, {
      ...(headers === undefined ? {} : { headers }),
      timeoutMs: CHECK_TIMEOUT_MS,
    })
    return response.status === 200 && isRecord(response.json) && response.json.status === 'ok'
  } catch {
    return false
  }
}

function asTarget(input: BatchServiceInput): ServiceTarget {
  return {
    runId: input.runId,
    workspace: input.workspace,
    databaseName: input.databaseName,
    ports: input.ports,
    secrets: input.secrets,
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
  }
}

function buildSpecs(input: BatchServiceInput): Record<keyof StartedBatchServices['services'], ServiceSpec> {
  const urls = serviceUrls(input.ports)
  const context: SpecContext = {
    input,
    target: asTarget(input),
    urls,
    secrets: secretValuesOf(input.secrets, input.runtimeSecrets),
  }
  return {
    platformApi: platformApiSpec(context),
    platformWorker: platformWorkerSpec(context),
    businessApi: businessApiSpec(context),
    businessWorker: businessWorkerSpec(context),
    web: webSpec(context),
  }
}

type SpecContext = {
  input: BatchServiceInput
  target: ServiceTarget
  urls: ReturnType<typeof serviceUrls>
  secrets: readonly string[]
}

async function requestReady(url: string, service: string): Promise<boolean> {
  try {
    const response = await requestJson(url, { timeoutMs: CHECK_TIMEOUT_MS })
    return (
      response.status === 200 &&
      isRecord(response.json) &&
      response.json.status === 'ok' &&
      response.json.service === service
    )
  } catch {
    return false
  }
}

function platformApiSpec(context: SpecContext): ServiceSpec {
  const { input, target, urls, secrets } = context
  return {
    name: 'platform-api',
    args: [resolve(input.runtimeRoot, 'platform/api/dist/main.js')],
    cwd: input.runtimeRoot,
    env: buildPlatformApiEnv(target),
    ready: () => healthy(urls.platformApi, '/health'),
    timeoutMs: 20_000,
    secrets,
  }
}

function platformWorkerSpec(context: SpecContext): ServiceSpec {
  const { input, target, urls, secrets } = context
  const headers = { 'x-platform-worker-token': input.secrets.workerToken }
  return {
    name: 'platform-worker',
    args: [resolve(input.runtimeRoot, 'platform/workers/media/dist/main.js')],
    cwd: input.runtimeRoot,
    env: buildWorkerEnv(target),
    ready: () => healthy(urls.platformWorker, '/health', headers),
    timeoutMs: 25_000,
    secrets,
  }
}

function businessApiSpec(context: SpecContext): ServiceSpec {
  const { input, target, urls, secrets } = context
  return {
    name: 'business-api',
    args: ['--conditions=production', resolve(input.repoRoot, 'apps/api/dist/main.js')],
    cwd: resolve(input.repoRoot, 'apps/api'),
    env: buildBusinessApiEnv(target),
    ready: () => requestReady(`${urls.businessApi}/health`, 'optisensus-api'),
    timeoutMs: 30_000,
    secrets,
  }
}

function businessWorkerSpec(context: SpecContext): ServiceSpec {
  const { input, target, secrets } = context
  return {
    name: 'business-worker',
    args: ['--conditions=production', resolve(input.repoRoot, 'apps/api/dist/worker.js')],
    cwd: resolve(input.repoRoot, 'apps/api'),
    env: buildBusinessWorkerEnv(target),
    readyLog: '"event":"worker.ready"',
    timeoutMs: 30_000,
    secrets,
  }
}

function webSpec(context: SpecContext): ServiceSpec {
  const { input, target, urls, secrets } = context
  return {
    name: 'optisensus-web',
    args: [resolve(input.repoRoot, 'apps/web/scripts/start.mts')],
    cwd: resolve(input.repoRoot, 'apps/web'),
    env: buildWebEnv(target),
    ready: () => requestReady(`${urls.web}/api/health`, 'optisensus-web'),
    timeoutMs: 30_000,
    secrets,
  }
}

export async function stopStartedServices(
  services: Partial<Record<keyof StartedBatchServices['services'], ManagedService>>,
  closeProxy?: () => Promise<void>,
) {
  const names = ['web', 'businessWorker', 'businessApi', 'platformWorker', 'platformApi'] as const
  const results: Array<ProcessStopResult & { name: string }> = []
  for (const name of names) {
    const service = services[name]
    if (service === undefined) continue
    try {
      results.push({ name, ...(await service.stop()) })
    } catch {
      results.push({ name, pid: service.pid, wasRunning: true, forced: false, stopped: false })
    }
  }
  try {
    await closeProxy?.()
    return { services: results }
  } catch (proxyError) {
    return { services: results, proxyError }
  }
}

async function rollbackStartup(
  error: unknown,
  handles: Partial<StartedBatchServices['services']>,
  closeProxy?: () => Promise<void>,
): Promise<never> {
  const stopped = await stopStartedServices(handles, closeProxy)
  const failures: unknown[] = [error]
  if ('proxyError' in stopped) failures.push(stopped.proxyError)
  for (const item of stopped.services) {
    if (!item.stopped) failures.push(new IntegrationError('SERVICE_STOP_FAILED', item.name + ' 未停止'))
  }
  if (failures.length > 1)
    throw new AggregateError(failures, '服务启动失败，部分资源未释放', { cause: error })
  throw error
}

export async function startBatchServices(input: BatchServiceInput): Promise<StartedBatchServices> {
  const mode: StartMode = input.mode ?? 'managed'
  const specs = buildSpecs(input)
  const order: JsonRecord[] = [{ order: 1, name: 'data-services', kind: 'compose', status: 'ready' }]
  const handles: Partial<Record<keyof StartedBatchServices['services'], ManagedService>> = {}
  const launch = async (
    key: keyof StartedBatchServices['services'],
    orderIndex: number,
  ): Promise<ManagedService> => {
    const spec = specs[key]
    if (spec === undefined) throw new IntegrationError('SERVICE_SPEC_MISSING', `缺少服务配置 ${key}`)
    if (key === 'platformWorker') await ensureDir(workerWorkDir(input.workspace))
    const service = await startManagedService(spec, mode)
    handles[key] = service
    order.push({ order: orderIndex, name: spec.name, kind: 'process', status: 'started', pid: service.pid })
    return service
  }
  const proxy =
    input.browserProxy && mode === 'managed'
      ? await startBrowserProxy(input.workspace, serviceUrls(input.ports).platformApi)
      : undefined
  try {
    if (proxy) {
      specs.platformApi.env.PLATFORM_API_TRUST_PROXY = 'true'
      for (const spec of [specs.businessApi, specs.businessWorker]) {
        spec.env.TC_PLATFORM_BASE_URL = proxy.url
        spec.env.NODE_EXTRA_CA_CERTS = proxy.certPath
      }
    }
    const platformApi = await launch('platformApi', 2)
    const platformWorker = await launch('platformWorker', 3)
    const businessApi = await launch('businessApi', 4)
    const businessWorker = await launch('businessWorker', 5)
    const web = await launch('web', 6)
    const checks = await collectServiceChecks({
      ports: input.ports,
      workerToken: input.secrets.workerToken,
    })
    return {
      ...(proxy ? { closeProxy: proxy.close } : {}),
      order,
      checks,
      urls: serviceUrls(input.ports),
      pids: {
        platformApi: platformApi.pid,
        platformWorker: platformWorker.pid,
        businessApi: businessApi.pid,
        businessWorker: businessWorker.pid,
        web: web.pid,
      },
      services: { platformApi, platformWorker, businessApi, businessWorker, web },
    }
  } catch (error) {
    return rollbackStartup(error, handles, proxy?.close)
  }
}

export async function stopServicePids(
  pids: Record<string, number>,
): Promise<Array<ProcessStopResult & { name: string }>> {
  const results: Array<ProcessStopResult & { name: string }> = []
  const entries = Object.entries(pids)
  for (const [name, pid] of entries.reverse()) {
    try {
      results.push({ name, ...(await terminateProcess(pid)) })
    } catch {
      results.push({ name, pid, wasRunning: true, forced: false, stopped: false })
    }
  }
  return results
}
