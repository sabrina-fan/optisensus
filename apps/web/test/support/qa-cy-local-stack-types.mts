import type { BatchSecrets, BatchState } from '../../../../tools/dev/integration/batch-state.mts'
import type { RuntimeManifest, RuntimeSecrets } from '../../../../tools/dev/integration/runtime-files.mts'

export const runtimeRootDefault = '/Users/tongchong/Desktop/tc-agent-runtime'
export const localStackStorageLabel =
  '本地 COS 文件系统模拟器（LocalFsObjectStore 落盘临时目录，非真实腾讯云 COS）'
export const localStackModelLabel = '本地确定性 HTTP 模型供应商（非真实供应商、无付费任务）'

export type ProxyLogEntry = {
  method: string
  path: string
  status: number
  durationMs: number
  injected?: 'writeComplete'
}

export type ProviderLogEntry = {
  method: string
  path: string
  purpose?: string
  modelId?: string
  invocationId?: string
  status: number
  providerRequestId?: string
}

export type LocalStackOptions = {
  label?: string
  runId?: string
  runtimeRoot?: string
  keepWorkspaceOnClose?: boolean
}

export type LocalStack = {
  runId: string
  workspace: string
  runtimeRoot: string
  platformApiBase: string
  apiBase: string
  webBase: string
  tlsProxyBase: string
  providerBase: string
  caPath: string
  ports: {
    platformApi: number
    platformWorker: number
    businessApi: number
    web: number
    proxy: number
    provider: number
  }
  secrets: BatchSecrets
  state: BatchState
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  proxyLogs: ProxyLogEntry[]
  providerLogs: ProviderLogEntry[]
  failNextWriteComplete: () => void
  platformVersion: (
    versionId: string,
    ownerNamespace: string,
    actorId: string,
  ) => Promise<Record<string, unknown>>
  platformInvocation: (
    invocationId: string,
    ownerNamespace: string,
    actorId: string,
  ) => Promise<Record<string, unknown>>
  storageFacts: (expectedDigests?: readonly string[]) => Promise<Record<string, unknown>>
  cleanupFacts: () => Promise<Record<string, unknown>>
  stop: () => Promise<Record<string, unknown>>
}
