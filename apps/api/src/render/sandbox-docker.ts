import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, lstat, readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  CONTAINER_SANDBOX_ENV,
  SANDBOX_LIMITS,
  containerToolCommand,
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
import type { SandboxCommandInput, SandboxCommandResult, SandboxMount } from './sandbox-types.ts'

export const SANDBOX_CONTAINER_LABEL = 'optisensus.render.sandbox=1'
export const SANDBOX_JOB_LABEL_PREFIX = 'optisensus.render.job='
const SANDBOX_USER = '65534:65534'
const TMPFS_SPEC = '/tmp:rw,noexec,nosuid,nodev,size=64m'
const MOUNT_PATH_FORBIDDEN = /[:\n\r\0]/u
const CONTAINER_NAME_PATTERN = /^optisensus-render-[0-9a-z-]+$/u
const SANDBOX_DRIVER_UNAVAILABLE = 'SANDBOX_DRIVER:docker'

export type DockerSandboxRunOptions = {
  image: string
  mounts: readonly SandboxMount[]
  command: readonly string[]
  containerName?: string
  stdin?: boolean
  workdir?: string
  labels?: readonly string[]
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

export function dockerSandboxRunArgs(options: DockerSandboxRunOptions): string[] {
  const memory = `${Math.round(SANDBOX_LIMITS.memoryBytes / (1024 * 1024))}m`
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
    SANDBOX_USER,
  )
  for (const mount of options.mounts) args.push(...assertContainerMount(mount))
  args.push('--tmpfs', TMPFS_SPEC)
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

export function dockerCliArgs(config: SandboxRuntimeConfig, args: readonly string[]): string[] {
  return config.dockerContext === undefined ? [...args] : ['--context', config.dockerContext, ...args]
}

export function dockerCliEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV ?? 'production',
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
  }
  for (const key of ['HOME', 'DOCKER_CONFIG', 'DOCKER_HOST', 'XDG_RUNTIME_DIR', 'TMPDIR'] as const) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

async function ensureDirectoryAccessible(dir: string, readOnly: boolean): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true })
  await chmod(dir, readOnly ? 0o755 : 0o777)
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const child = join(dir, entry.name)
    if (entry.isDirectory()) {
      await ensureDirectoryAccessible(child, readOnly)
      continue
    }
    if (!entry.isFile()) continue
    const info = await lstat(child)
    if ((info.mode & 0o004) === 0) await chmod(child, (info.mode & 0o777) | 0o044)
  }
}

async function prepareMount(mount: SandboxMount): Promise<void> {
  const info = await lstat(mount.hostPath).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '沙箱挂载目录不可用', `MOUNT:${mount.hostPath}`)
  }
  await ensureDirectoryAccessible(mount.hostPath, mount.readOnly)
}

export async function prepareDockerMounts(mounts: readonly SandboxMount[]): Promise<void> {
  for (const mount of mounts) await prepareMount(mount)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type QuietResult = { code: number | null; stdout: string; stderr: string }

function runDockerQuiet(
  config: SandboxRuntimeConfig,
  args: readonly string[],
  timeoutMs: number,
): Promise<QuietResult> {
  return new Promise<QuietResult>((resolve) => {
    let child: ChildProcess
    try {
      child = spawn(config.dockerBin, dockerCliArgs(config, args), {
        env: dockerCliEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      })
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: error instanceof Error ? error.message : String(error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => terminateProcessTree(child), timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: null, stdout, stderr: error.message })
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

export async function forceRemoveContainer(
  config: SandboxRuntimeConfig,
  containerName: string,
  verify: boolean,
): Promise<void> {
  const deadline = Date.now() + (verify ? 4_000 : 1_500)
  for (;;) {
    await runDockerQuiet(config, ['rm', '-f', containerName], 1_500)
    if (!verify) return
    const inspect = await runDockerQuiet(config, ['container', 'inspect', containerName], 1_200)
    if (inspect.code !== 0) return
    if (Date.now() >= deadline) return
    await delay(50)
  }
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
  job: {
    readonly config: SandboxRuntimeConfig
    readonly mounts: readonly SandboxMount[]
    readonly id: string
  },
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
    }),
  )
}

async function startDockerCommand(
  job: {
    readonly config: SandboxRuntimeConfig
    readonly mounts: readonly SandboxMount[]
    readonly id: string
  },
  options: SandboxCommandInput,
  mappedArgs: readonly string[],
  cap: number,
): Promise<RunningDocker> {
  await prepareDockerMounts(job.mounts)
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

export async function runDockerCommand(
  job: {
    readonly config: SandboxRuntimeConfig
    readonly mounts: readonly SandboxMount[]
    readonly id: string
  },
  options: SandboxCommandInput,
  mappedArgs: readonly string[],
  cap: number = DEFAULT_MAX_OUTPUT_BYTES,
): Promise<SandboxCommandResult> {
  const running = await startDockerCommand(job, options, mappedArgs, cap)
  const { config } = job
  return new Promise<SandboxCommandResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      running.capture.timedOut = true
      running.kill()
    }, options.timeoutMs)
    running.child.on('close', (code, signal) => {
      if (running.capture.settled) return
      running.capture.settled = true
      clearTimeout(timer)
      if (signal !== null) running.markNeedsCleanup()
      void forceRemoveContainer(config, running.containerName, running.needsVerifiedCleanup())
        .catch(() => undefined)
        .then(() => {
          const capture = running.capture
          if (capture.spawnError !== undefined || capture.timedOut || capture.exceeded || code !== 0) {
            reject(dockerFailure(options, capture, code))
            return
          }
          resolve({
            stdout: Buffer.concat(capture.chunks),
            stderr: capture.stderr.trim(),
            exitCode: 0,
          })
        })
    })
  })
}
