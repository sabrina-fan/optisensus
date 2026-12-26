import { randomBytes } from 'node:crypto'
import { basename } from 'node:path'
import {
  CONTAINER_SANDBOX_ENV,
  SANDBOX_LIMITS,
  containerToolCommand,
  defaultSandboxIdentity,
  type SandboxIdentity,
  type SandboxRuntimeConfig,
  type SandboxToolRole,
} from './sandbox-config.ts'
import { renderFail } from './errors.ts'
import type { SandboxCommandInput, SandboxMount } from './sandbox-types.ts'

export { SANDBOX_CONTAINER_LABEL, SANDBOX_JOB_LABEL_PREFIX } from './sandbox-config.ts'
export { prepareDockerMounts } from './sandbox-mounts.ts'

export const SANDBOX_DRIVER_DETAIL = 'SANDBOX_DRIVER:docker'
const MOUNT_PATH_FORBIDDEN = /[:\n\r\0]/u
const CONTAINER_NAME_PATTERN = /^optisensus-render-[0-9a-z-]+$/u
const MIB = 1024 * 1024
const MAX_ID = 2_147_483_647

export type DockerSandboxRunOptions = {
  image: string
  mounts: readonly SandboxMount[]
  command: readonly string[]
  containerName?: string
  stdin?: boolean
  workdir?: string
  labels?: readonly string[]
  uid?: number
  gid?: number
}

function assertContainerMount(mount: SandboxMount): string[] {
  if (
    typeof mount.hostPath !== 'string' ||
    !mount.hostPath.startsWith('/') ||
    MOUNT_PATH_FORBIDDEN.test(mount.hostPath)
  ) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱挂载路径不合法', 'MOUNT:hostPath')
  }
  if (
    typeof mount.sandboxPath !== 'string' ||
    !mount.sandboxPath.startsWith('/work/') ||
    MOUNT_PATH_FORBIDDEN.test(mount.sandboxPath)
  ) {
    renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器挂载路径不合法', 'MOUNT:sandboxPath')
  }
  return ['-v', `${mount.hostPath}:${mount.sandboxPath}:${mount.readOnly ? 'ro' : 'rw'}`]
}

function dockerIdentity(options: Pick<DockerSandboxRunOptions, 'uid' | 'gid'>): SandboxIdentity {
  const fallback = defaultSandboxIdentity()
  const identity = { uid: options.uid ?? fallback.uid, gid: options.gid ?? fallback.gid }
  for (const id of [identity.uid, identity.gid]) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_ID) {
      renderFail('RENDER_SANDBOX_UNAVAILABLE', '沙箱容器身份必须为非 root UID/GID', 'CONFIG:SANDBOX_IDENTITY')
    }
  }
  return identity
}

function tmpfsSpec(): string {
  const size = Math.round(SANDBOX_LIMITS.tmpfsBytes / MIB)
  return `/tmp:rw,noexec,nosuid,nodev,size=${size}m`
}

export function dockerSandboxRunArgs(options: DockerSandboxRunOptions): string[] {
  const memory = `${Math.round(SANDBOX_LIMITS.memoryBytes / MIB)}m`
  const identity = dockerIdentity(options)
  const args = ['run', '--rm', '--pull=never']
  if (options.containerName !== undefined) {
    if (!CONTAINER_NAME_PATTERN.test(options.containerName)) {
      renderFail('RENDER_PATH_FORBIDDEN', '沙箱容器名称不合法', 'SANDBOX_CONTAINER_NAME')
    }
    args.push('--name', options.containerName)
  }
  if (options.stdin === true) args.push('-i')
  args.push(
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    String(SANDBOX_LIMITS.pids),
    '--memory',
    memory,
    '--memory-swap',
    memory,
    '--cpus',
    String(SANDBOX_LIMITS.cpus),
    '--user',
    `${identity.uid}:${identity.gid}`,
  )
  for (const mount of options.mounts) args.push(...assertContainerMount(mount))
  args.push('--tmpfs', tmpfsSpec())
  if (options.workdir !== undefined) args.push('--workdir', options.workdir)
  for (const label of options.labels ?? []) args.push('--label', label)
  for (const [key, value] of Object.entries(CONTAINER_SANDBOX_ENV)) {
    args.push('--env', `${key}=${value}`)
  }
  args.push(options.image, ...options.command)
  return args
}

export function createContainerName(jobId: string): string {
  return `optisensus-render-${jobId}-${randomBytes(4).toString('hex')}`
}

const SHELL_COMMANDS: ReadonlySet<string> = new Set(['sh', 'bash', '/bin/sh', '/bin/bash'])

export function inferSandboxToolRole(command: string, label: string): SandboxToolRole {
  if (SHELL_COMMANDS.has(command)) return 'shell'
  const name = basename(command)
  if (name === 'ffmpeg') return 'ffmpeg'
  if (name === 'ffprobe') return 'ffprobe'
  if (name.includes('chrome') || name.includes('chromium')) return 'chromium'
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', '容器沙箱拒绝未声明工具角色', `SANDBOX_TOOL:${label}`)
}

export function containerCommand(
  config: SandboxRuntimeConfig,
  options: Pick<SandboxCommandInput, 'toolRole' | 'command' | 'label'>,
): string {
  const role = options.toolRole ?? inferSandboxToolRole(options.command, options.label)
  return containerToolCommand(config, role)
}
