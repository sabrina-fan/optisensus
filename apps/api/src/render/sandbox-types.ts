import type { CdpClient } from '../hypit/cdp.ts'
import type { RenderErrorCode } from './errors.ts'
import type { SandboxRuntimeConfig, SandboxToolRole } from './sandbox-config.ts'

export type SandboxDiskOptions = {
  directoryBytes?: (roots: readonly string[]) => Promise<number>
  availableBytes?: (path: string) => Promise<number>
  limitBytes?: number
  intervalMs?: number
}

export type SandboxMount = {
  hostPath: string
  sandboxPath: string
  readOnly: boolean
}

export type SandboxCommandInput = {
  toolRole?: SandboxToolRole
  command: string
  args: readonly string[]
  env: NodeJS.ProcessEnv
  cwd?: string
  timeoutMs: number
  label: string
  maxOutputBytes?: number
  missingCode?: RenderErrorCode
  timeoutCode?: RenderErrorCode
  failureCode?: RenderErrorCode
}

export type SandboxCommandOptions = SandboxCommandInput & {
  job?: SandboxJob
}

export type SandboxCommandResult = {
  stdout: Buffer
  stderr: string
  exitCode: number
}

export type BlockedRequest = {
  url: string
  reason: 'external-network-blocked'
}

export type ChromiumVersion = {
  product: string
  userAgent: string
  protocolVersion: string
}

export type SandboxChromium = {
  client: CdpClient
  version: ChromiumVersion
  blockedRequests: BlockedRequest[]
  close(): Promise<void>
}

type ChromiumJobOptions = {
  chromiumPath: string
  profileDir: string
  env: NodeJS.ProcessEnv
  width: number
  height: number
  timeoutMs: number
}

export type ChromiumLaunchOptions = ChromiumJobOptions & {
  job: SandboxJob
}

export type SandboxJob = {
  readonly config: SandboxRuntimeConfig
  readonly mounts: readonly SandboxMount[]
  readonly id: string
  readonly disk?: SandboxDiskOptions
  mapPath(hostPath: string, label?: string): string
  mapArgs(args: readonly string[]): string[]
  runCommand(options: SandboxCommandInput): Promise<SandboxCommandResult>
  launchChromium(options: ChromiumJobOptions): Promise<SandboxChromium>
}
