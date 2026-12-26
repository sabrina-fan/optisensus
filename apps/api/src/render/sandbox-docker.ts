import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { basename } from 'node:path'
import {
  CONTAINER_SANDBOX_ENV,
  SANDBOX_CONTAINER_LABEL,
  SANDBOX_JOB_LABEL_PREFIX,
  SANDBOX_LIMITS,
  containerToolCommand,
  defaultSandboxIdentity,
  type SandboxIdentity,
  type SandboxRuntimeConfig,
  type SandboxToolRole,
} from './sandbox-config.ts'
import {
  DEFAULT_MAX_OUTPUT_BYTES,
  attachCapture,
  emptyCapture,
  terminateProcessTree,
  type Capture,
} from './sandbox-capture.ts'
import { RenderError, renderFail } from './errors.ts'
import { dockerCliArgs, dockerCliEnv, forceRemoveContainer } from './sandbox-cli.ts'
import {
  assertHostDiskCapacity,
  createSandboxDiskGuard,
  writableMountRoots,
  type SandboxDiskGuard,
  type SandboxDiskOptions,
} from './sandbox-disk.ts'
import { prepareDockerMounts } from './sandbox-mounts.ts'
import {
  registerActiveSandboxContainer,
  releaseActiveSandboxContainer,
  scheduleSandboxOrphanReap,
} from './sandbox-reaper.ts'
import type { SandboxCommandInput, SandboxCommandResult, SandboxMount } from './sandbox-types.ts'

export { SANDBOX_CONTAINER_LABEL, SANDBOX_JOB_LABEL_PREFIX } from './sandbox-config.ts'
export { dockerCliArgs, dockerCliEnv, forceRemoveContainer } from './sandbox-cli.ts'
export { prepareDockerMounts } from './sandbox-mounts.ts'

const MOUNT_PATH_FORBIDDEN = /[:\n\r\0]/u
const CONTAINER_NAME_PATTERN = /^optisensus-render-[0-9a-z-]+$/u
const SANDBOX_DRIVER_UNAVAILABLE = 'SANDBOX_DRIVER:docker'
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

type DockerJob = {
  readonly config: SandboxRuntimeConfig
  readonly mounts: readonly SandboxMount[]
  readonly id: string
  readonly disk?: SandboxDiskOptions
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

function inferToolRole(command: string, label: string): SandboxToolRole {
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
  const role = options.toolRole ?? inferToolRole(options.command, options.label)
  return containerToolCommand(config, role)
}

function unavailableDocker(message: string): RenderError {
  return new RenderError(
    'RENDER_SANDBOX_UNAVAILABLE',
    '无法启动容器沙箱运行时',
    `${SANDBOX_DRIVER_UNAVAILABLE}:${message}`,
  )
}

function detailOf(capture: Capture): string | undefined {
  const detail = capture.stderr.trim().slice(-8192)
  return detail.length > 0 ? detail : undefined
}

function exitCodeFailure(
  options: SandboxCommandInput,
  code: number | null,
  detail: string | undefined,
): RenderError {
  if (code === 125) {
    return new RenderError(
      'RENDER_SANDBOX_UNAVAILABLE',
      '容器沙箱运行时执行失败',
      detail ?? SANDBOX_DRIVER_UNAVAILABLE,
    )
  }
  if (code === 126 || code === 127) {
    return new RenderError(
      options.missingCode ?? 'RENDER_DEPENDENCY_MISSING',
      `缺少渲染依赖：${options.label}`,
      detail,
    )
  }
  return new RenderError(
    options.failureCode ?? 'RENDER_FAILED',
    `${options.label}失败（退出码 ${code ?? '未知'}）`,
    detail,
  )
}

function dockerFailure(options: SandboxCommandInput, capture: Capture, code: number | null): RenderError {
  if (capture.spawnError !== undefined) return unavailableDocker(capture.spawnError.message)
  if (capture.timedOut) {
    return new RenderError(options.timeoutCode ?? 'RENDER_TIMEOUT', `${options.label}超时`)
  }
  if (capture.exceeded) {
    return new RenderError(options.failureCode ?? 'RENDER_FAILED', `${options.label}输出超过大小上限`)
  }
  return exitCodeFailure(options, code, detailOf(capture))
}

type RunningDocker = {
  child: ChildProcess
  containerName: string
  capture: Capture
  kill(): void
  markNeedsCleanup(): void
  needsVerifiedCleanup(): boolean
}

function dockerRunArgs(
  job: DockerJob,
  options: SandboxCommandInput,
  mappedArgs: readonly string[],
  containerName: string,
): string[] {
  const { config } = job
  if (config.image === undefined) {
    renderFail(
      'RENDER_SANDBOX_UNAVAILABLE',
      '容器渲染沙箱缺少镜像配置',
      'CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE',
    )
  }
  const command = [containerCommand(config, options), ...mappedArgs]
  return dockerCliArgs(
    config,
    dockerSandboxRunArgs({
      image: config.image,
      mounts: job.mounts,
      command,
      containerName,
      workdir: '/tmp',
      labels: [SANDBOX_CONTAINER_LABEL, `${SANDBOX_JOB_LABEL_PREFIX}${job.id}`],
      uid: config.uid,
      gid: config.gid,
    }),
  )
}

async function startDockerCommand(
  job: DockerJob,
  options: SandboxCommandInput,
  mappedArgs: readonly string[],
  cap: number,
): Promise<RunningDocker> {
  await prepareDockerMounts(job.mounts)
  await assertHostDiskCapacity(job.mounts, job.disk)
  const containerName = createContainerName(job.id)
  const args = dockerRunArgs(job, options, mappedArgs, containerName)
  const capture = emptyCapture()
  let child: ChildProcess
  try {
    child = spawn(job.config.dockerBin, args, {
      env: dockerCliEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })
  } catch (error) {
    throw unavailableDocker(error instanceof Error ? error.message : String(error))
  }
  let verifiedCleanup = false
  const kill = (): void => {
    verifiedCleanup = true
    terminateProcessTree(child)
  }
  attachCapture(child, capture, cap, kill)
  child.on('error', (error) => {
    capture.spawnError = error
  })
  registerActiveSandboxContainer(containerName, job.id)
  return {
    child,
    containerName,
    capture,
    kill,
    markNeedsCleanup: () => {
      verifiedCleanup = true
    },
    needsVerifiedCleanup: () => verifiedCleanup,
  }
}

type DockerCompletion = {
  job: DockerJob
  options: SandboxCommandInput
  running: RunningDocker
  code: number | null
  guard: SandboxDiskGuard
}

async function completeDockerRun(completion: DockerCompletion): Promise<SandboxCommandResult> {
  const { job, options, running, code, guard } = completion
  await guard.stop().catch(() => undefined)
  await forceRemoveContainer(job.config, running.containerName, running.needsVerifiedCleanup()).catch(
    () => undefined,
  )
  releaseActiveSandboxContainer(running.containerName)
  scheduleSandboxOrphanReap(job.config)
  const capture = running.capture
  if (capture.spawnError !== undefined || capture.timedOut || capture.exceeded) {
    throw dockerFailure(options, capture, code)
  }
  const diskError = guard.failure()
  if (diskError !== undefined) throw diskError
  if (code !== 0) throw dockerFailure(options, capture, code)
  return {
    stdout: Buffer.concat(capture.chunks),
    stderr: capture.stderr.trim(),
    exitCode: 0,
  }
}

function startDockerGuard(
  job: DockerJob,
  options: SandboxCommandInput,
  running: RunningDocker,
): SandboxDiskGuard {
  const guard = createSandboxDiskGuard({
    roots: writableMountRoots(job.mounts),
    options: job.disk,
    failureCode: options.failureCode,
    onExceeded: () => running.kill(),
  })
  running.child.once('spawn', () => guard.start())
  return guard
}

export async function runDockerCommand(
  job: DockerJob,
  options: SandboxCommandInput,
  mappedArgs: readonly string[],
  cap: number = DEFAULT_MAX_OUTPUT_BYTES,
): Promise<SandboxCommandResult> {
  const running = await startDockerCommand(job, options, mappedArgs, cap)
  return new Promise<SandboxCommandResult>((resolve, reject) => {
    const guard = startDockerGuard(job, options, running)
    const timer = setTimeout(() => {
      running.capture.timedOut = true
      running.kill()
    }, options.timeoutMs)
    running.child.on('close', (code, signal) => {
      if (running.capture.settled) return
      running.capture.settled = true
      clearTimeout(timer)
      if (signal !== null) running.markNeedsCleanup()
      void completeDockerRun({ job, options, running, code, guard }).then(resolve, reject)
    })
  })
}
