import { fileURLToPath } from 'node:url'
import type { ManagedService } from '../../../../tools/dev/integration/process-runner.mts'
import { prepareQaLoadSetup, type QaLoadSetup } from './qa-load-environment-setup.mts'
import {
  closeSetupResources,
  disposeQaLoadSetup,
  restartPlatformApi,
  startExtraBusinessApi,
  startQaLoadServices,
  stopManagedService,
  stopManagedServices,
  type PlatformRuntimeOverrides,
  type QaLoadServices,
} from './qa-load-environment-support.mts'
import type { QaLoadEnvironment, QaLoadEnvironmentOptions } from './qa-load-environment-types.mts'

export type { QaLoadEnvironment, QaLoadEnvironmentOptions } from './qa-load-environment-types.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))

function createEnvironment(
  setup: QaLoadSetup,
  services: QaLoadServices,
  managed: Map<string, ManagedService>,
  options: QaLoadEnvironmentOptions,
): QaLoadEnvironment {
  return {
    runId: setup.runId,
    workspace: setup.workspace,
    repoRoot: setup.repoRoot,
    runtimeRoot: setup.runtimeRoot,
    context: setup.context,
    urls: setup.urls,
    dirs: setup.dirs,
    provider: setup.provider,
    simulator: setup.simulator,
    gateway: services.gateway,
    runtimeDb: services.runtimeDb,
    groups: services.groups,
    ctx: services.ctx,
    secrets: services.secrets,
    pids: () => Object.fromEntries([...managed.entries()].map(([name, service]) => [name, service.pid])),
    serviceTails: () =>
      Object.fromEntries([...managed.entries()].map(([name, service]) => [name, service.tail()])),
    businessEnv: (overrides = {}) => ({ ...services.baseEnv, ...overrides }),
    startExtraBusinessApi: (overrides, name = 'businessApiExtra') =>
      startExtraBusinessApi(setup, services.baseEnv, managed, { overrides, name }),
    restartPlatformApi: (overrides: PlatformRuntimeOverrides = {}) =>
      restartPlatformApi(setup, managed, services.secrets, options, overrides),
    stopService: (name) => stopManagedService(managed, name),
    stopAll: () => stopManagedServices(managed),
    dispose: () => disposeQaLoadSetup(setup, services, managed),
  }
}

export async function startQaLoadEnvironment(
  options: QaLoadEnvironmentOptions = {},
): Promise<QaLoadEnvironment> {
  const setup = await prepareQaLoadSetup(root, options)
  const managed = new Map<string, ManagedService>()
  try {
    const services = await startQaLoadServices(setup, options, managed)
    return createEnvironment(setup, services, managed, options)
  } catch (error) {
    await stopManagedServices(managed)
    await closeSetupResources(setup)
    throw error
  }
}
