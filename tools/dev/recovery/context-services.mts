import { resolve } from 'node:path'
import { ensureDir } from '../integration/safety.mts'
import {
  startManagedService,
  type ManagedService,
  type ProcessStopResult,
  type ServiceSpec,
} from '../integration/process-runner.mts'
import { businessHealth } from './business.mts'
import { businessEnvOf, platformEnvOf, redactionSecretsOf, serviceUrls, workerEnvOf } from './context-env.mts'
import type { RecoveryEnvironment, RunningServices } from './context-types.mts'
import { platformHealth, workerHealth } from './platform.mts'
import { startFaultProxy } from './proxy.mts'

type ServiceKey = 'platformApi' | 'platformWorker' | 'businessApi'

type NamedSpec = { readonly key: ServiceKey; readonly spec: ServiceSpec }

function platformSpec(
  env: RecoveryEnvironment,
  urls: RunningServices['urls'],
  redaction: string[],
): NamedSpec {
  return {
    key: 'platformApi',
    spec: {
      name: 'platform-api',
      args: [resolve(env.runtimeRoot, 'platform/api/dist/main.js')],
      cwd: env.runtimeRoot,
      env: platformEnvOf(env),
      ready: () => platformHealth(urls.platformApi),
      timeoutMs: 20_000,
      secrets: redaction,
    },
  }
}

function workerSpec(env: RecoveryEnvironment, urls: RunningServices['urls'], redaction: string[]): NamedSpec {
  return {
    key: 'platformWorker',
    spec: {
      name: 'platform-worker',
      args: [resolve(env.runtimeRoot, 'platform/workers/media/dist/main.js')],
      cwd: env.runtimeRoot,
      env: workerEnvOf(env),
      ready: () => workerHealth(urls.platformWorker, env.secrets.workerToken),
      timeoutMs: 25_000,
      secrets: redaction,
    },
  }
}

function businessSpec(
  env: RecoveryEnvironment,
  urls: RunningServices['urls'],
  proxyUrl: string,
  redaction: string[],
): NamedSpec {
  return {
    key: 'businessApi',
    spec: {
      name: 'business-api',
      args: ['--conditions=production', resolve(env.repoRoot, 'apps/api/dist/main.js')],
      cwd: resolve(env.repoRoot, 'apps/api'),
      env: businessEnvOf(env, proxyUrl),
      ready: () => businessHealth(urls.businessApi),
      timeoutMs: 30_000,
      secrets: redaction,
    },
  }
}

async function startAllSpecs(
  specs: readonly NamedSpec[],
  started: ManagedService[],
): Promise<Record<ServiceKey, ManagedService>> {
  const platformApi = await startManagedService(specs[0]!.spec)
  started.push(platformApi)
  const platformWorker = await startManagedService(specs[1]!.spec)
  started.push(platformWorker)
  const businessApi = await startManagedService(specs[2]!.spec)
  started.push(businessApi)
  return { platformApi, platformWorker, businessApi }
}

function runningOf(
  env: RecoveryEnvironment,
  proxy: RunningServices['proxy'],
  urls: RunningServices['urls'],
  services: Record<ServiceKey, ManagedService>,
): RunningServices {
  return {
    services,
    proxy,
    urls: { ...urls, proxy: proxy.url },
    pids: {
      platformApi: services.platformApi.pid,
      platformWorker: services.platformWorker.pid,
      businessApi: services.businessApi.pid,
    },
  }
}

async function stopStarted(
  services: readonly ManagedService[],
  proxy: RunningServices['proxy'],
): Promise<void> {
  for (const service of [...services].reverse()) {
    await service.stop().catch(() => undefined)
  }
  await proxy.close().catch(() => undefined)
}

export async function startTopologyServices(env: RecoveryEnvironment): Promise<RunningServices> {
  if (env.running !== undefined) return env.running
  const urls = serviceUrls(env)
  const proxy = await startFaultProxy(urls.platformApi, { cert: env.tls.cert, key: env.tls.key })
  const redaction = redactionSecretsOf(env)
  await ensureDir(resolve(env.activeWorkspace, 'worker-work'), 0o700)
  await ensureDir(resolve(env.activeWorkspace, 'preview-cache'), 0o700)
  const specs = [
    platformSpec(env, urls, redaction),
    workerSpec(env, urls, redaction),
    businessSpec(env, urls, proxy.url, redaction),
  ]
  const started: ManagedService[] = []
  try {
    const services = await startAllSpecs(specs, started)
    const running = runningOf(env, proxy, urls, services)
    env.running = running
    return running
  } catch (error) {
    await stopStarted(started, proxy)
    throw error
  }
}

export async function stopTopologyServices(
  env: RecoveryEnvironment,
): Promise<Array<ProcessStopResult & { name: string }>> {
  const running = env.running
  if (running === undefined) return []
  const results: Array<ProcessStopResult & { name: string }> = []
  for (const [name, service] of [
    ['businessApi', running.services.businessApi],
    ['platformWorker', running.services.platformWorker],
    ['platformApi', running.services.platformApi],
  ] as const) {
    try {
      results.push({ name, ...(await service.stop()) })
    } catch {
      results.push({ name, pid: service.pid, wasRunning: true, forced: false, stopped: false })
    }
  }
  await running.proxy.close().catch(() => undefined)
  delete env.running
  return results
}
