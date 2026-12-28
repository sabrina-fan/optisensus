import type { BatchContext } from '../../../../tools/dev/integration/prepare-ops.mts'
import type { RuntimeDb } from '../../../../infrastructure/database/support/qa-load-runtime-db.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { QaLoadGateway } from './qa-load-gateway.mts'
import type { ProviderProxy } from './qa-load-provider-proxy.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type QaLoadDirs = {
  cas: string
  work: string
  previewCache: string
  businessTmp: string
  workerWork: string
  storage: string
  runtimeTmp: string
}

export type QaLoadEnvironmentOptions = {
  runtimeModels?: boolean
  runId?: string
  platformPolicy?: string
  providerDelayMs?: number
  partSizeBytes?: number
  maxObjectBytes?: number
  businessEnv?: Record<string, string>
  platformEntry?: string
  platformEnv?: Record<string, string> | ((context: BatchContext) => Record<string, string>)
  extraServiceClients?: readonly unknown[] | ((context: BatchContext) => readonly unknown[])
  serviceSecrets?: readonly string[] | ((context: BatchContext) => readonly string[])
}

export type QaLoadEnvironment = {
  runId: string
  workspace: string
  repoRoot: string
  runtimeRoot: string
  context: BatchContext
  urls: {
    platformApi: string
    platformWorker: string
    businessApi: string
    gateway: string
    provider: string
  }
  dirs: QaLoadDirs
  provider: ProviderProxy
  simulator: Mp005Simulator
  gateway: QaLoadGateway
  runtimeDb: RuntimeDb
  groups: { cy: SyntheticGroup; ic: SyntheticGroup }
  ctx: FlowContext
  secrets: string[]
  pids(): Record<string, number>
  serviceTails(): Record<string, string>
  businessEnv(overrides?: Record<string, string>): Record<string, string>
  startExtraBusinessApi(
    overrides: Record<string, string>,
    name?: string,
  ): Promise<{ name: string; port: number; base: string }>
  restartPlatformApi(overrides?: { platformPolicy?: string; executionTimeoutMs?: string }): Promise<void>
  stopService(name: string): Promise<void>
  stopAll(): Promise<void>
  dispose(): Promise<void>
}
