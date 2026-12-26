import type { BatchSecrets, BatchState, ServicePorts } from '../integration/batch-state.mts'
import type { ManagedService } from '../integration/process-runner.mts'
import type { RuntimeManifest, RuntimeSecrets } from '../integration/runtime-files.mts'
import type { RecoveryComposePorts, RecoveryComposeSecrets } from './compose.mts'
import type { FaultProxy } from './proxy.mts'

export type RecoveryKey = {
  readonly keyId: string
  readonly clientId: string
  readonly privateKeyPem: string
  readonly publicKeyPem: string
}

type PlatformAuthMode = 'old-dual' | 'rotated-only'
type ServiceAuthKeyMode = 'old' | 'rotated'

export type RecoveryTls = {
  readonly certPath: string
  readonly keyPath: string
  readonly cert: string
  readonly key: string
}

export type RunningServices = {
  readonly services: {
    readonly platformApi: ManagedService
    readonly platformWorker: ManagedService
    readonly businessApi: ManagedService
  }
  readonly proxy: FaultProxy
  readonly urls: {
    readonly platformApi: string
    readonly platformWorker: string
    readonly businessApi: string
    readonly proxy: string
  }
  readonly pids: Record<string, number>
}

export type RecoveryEnvironment = {
  readonly repoRoot: string
  readonly runtimeRoot: string
  readonly runId: string
  readonly runRoot: string
  readonly workspaceA: string
  readonly workspaceB: string
  readonly evidenceDir: string
  readonly storageRoot: string
  readonly passwords: RecoveryComposeSecrets
  readonly rotatedKey: RecoveryKey
  readonly workerKey: RecoveryKey
  readonly cleanupKey: RecoveryKey
  readonly tls: RecoveryTls
  secrets: BatchSecrets
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  state: BatchState
  dbPorts: RecoveryComposePorts
  servicePorts: ServicePorts
  activeWorkspace: string
  topologyLabel: 'A' | 'B'
  authMode: ServiceAuthKeyMode
  platformAuthMode: PlatformAuthMode
  capacityTimeoutMs: number | undefined
  running?: RunningServices
  readonly usedPorts: Set<number>
}

export type PrepareInput = {
  readonly repoRoot: string
  readonly runtimeRoot: string
  readonly runId: string
  readonly evidenceDir: string
  readonly target?: string
}
