import { spawn, type ChildProcess } from 'node:child_process'
import { lstat, mkdir, realpath, unlink } from 'node:fs/promises'
import { connect } from 'node:net'
import { dirname } from 'node:path'
import { RenderError, renderFail } from './errors.ts'
import {
  SANDBOX_CONTAINER_LABEL,
  SANDBOX_JOB_LABEL_PREFIX,
  SANDBOX_LIMITS,
  SANDBOX_OWNER_LABEL_PREFIX,
  containerToolCommand,
  isSandboxOwnerScope,
} from './sandbox-config.ts'
import { dockerCliArgs, dockerCliEnv } from './sandbox-cli.ts'
import { dockerSandboxRunArgs } from './sandbox-docker.ts'
import { terminateProcessTree } from './sandbox-capture.ts'
import type { SandboxDiskGuard } from './sandbox-disk.ts'
import type { WorkerOwner } from './worker-ledger.ts'
import type { ValidatedWorkerRequest } from './worker-validation.ts'
import type { RenderWorkerConfig } from './worker-config.ts'

export const MAX_STDERR_CHARS = 8192
const SOCKET_PROBE_MS = 300

export type SpawnState = {
  child: ChildProcess
  spawnError: Error | undefined
  timedOut: boolean
  exceeded: boolean
  cancelled: boolean
  needsVerify: boolean
  settled: boolean
  finishing: boolean
  stderr: string
  stdoutBytes: number
  guard: SandboxDiskGuard | undefined
  timer: NodeJS.Timeout | undefined
}

export function terminateSpawnChild(state: SpawnState): void {
  state.needsVerify = true
  terminateProcessTree(state.child)
}

export function createSpawnState(child: ChildProcess, needsVerify: boolean): SpawnState {
  return {
    child,
    spawnError: undefined,
    timedOut: false,
    exceeded: false,
    cancelled: false,
    needsVerify,
    settled: false,
    finishing: false,
    stderr: '',
    stdoutBytes: 0,
    guard: undefined,
    timer: undefined,
  }
}

export function resourceRequest(
  owner: WorkerOwner,
  request: ValidatedWorkerRequest,
  config: RenderWorkerConfig,
) {
  return {
    owner,
    requestId: request.requestId,
    jobId: request.jobId,
    containerName: request.containerName,
    kind: request.kind,
    memoryBytes: SANDBOX_LIMITS.memoryBytes,
    tmpfsBytes: SANDBOX_LIMITS.tmpfsBytes,
    tempDiskBytes: config.jobTempDiskBytes,
    leaseMs: config.leaseMs,
  }
}

function commandArgs(
  config: RenderWorkerConfig,
  request: ValidatedWorkerRequest,
  ownerScope: string,
): string[] {
  const image = config.sandbox.image
  if (image === undefined) {
    renderFail(
      'RENDER_SANDBOX_UNAVAILABLE',
      '容器渲染沙箱缺少镜像配置',
      'CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE',
    )
  }
  if (!isSandboxOwnerScope(ownerScope)) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程 owner scope 无效', 'WORKER_SCOPE_INVALID')
  }
  const tool = containerToolCommand(config.sandbox, request.toolRole)
  const command =
    request.kind === 'stream'
      ? ['/bin/sh', '-c', 'exec "$@" 3<&0 4>&1', 'sh', tool, ...request.args]
      : [tool, ...request.args]
  return dockerCliArgs(
    config.sandbox,
    dockerSandboxRunArgs({
      image,
      mounts: request.mounts,
      command,
      containerName: request.containerName,
      stdin: request.kind === 'stream',
      workdir: '/tmp',
      labels: [
        SANDBOX_CONTAINER_LABEL,
        `${SANDBOX_JOB_LABEL_PREFIX}${request.jobId}`,
        `${SANDBOX_OWNER_LABEL_PREFIX}${ownerScope}`,
      ],
      uid: config.sandbox.uid,
      gid: config.sandbox.gid,
    }),
  )
}

export function spawnDocker(
  config: RenderWorkerConfig,
  request: ValidatedWorkerRequest,
  ownerScope: string,
): ChildProcess {
  const args = commandArgs(config, request, ownerScope)
  try {
    return spawn(config.sandbox.dockerBin, args, {
      env: dockerCliEnv(),
      stdio: request.kind === 'stream' ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })
  } catch (error) {
    return renderFail(
      'RENDER_SANDBOX_UNAVAILABLE',
      '无法启动容器沙箱运行时',
      `SANDBOX_DRIVER:docker:${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

function commandProcessFailure(
  request: Extract<ValidatedWorkerRequest, { kind: 'command' }>,
  state: SpawnState,
  guardError: RenderError | undefined,
): RenderError | undefined {
  if (state.spawnError !== undefined) {
    return new RenderError(
      'RENDER_SANDBOX_UNAVAILABLE',
      '无法启动容器沙箱运行时',
      `SANDBOX_DRIVER:docker:${state.spawnError.message}`,
    )
  }
  if (state.timedOut) {
    return new RenderError(request.timeoutCode ?? 'RENDER_TIMEOUT', `${request.label}超时`)
  }
  if (state.exceeded) {
    return new RenderError(request.failureCode ?? 'RENDER_FAILED', `${request.label}输出超过大小上限`)
  }
  if (state.cancelled) {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程已取消任务', 'WORKER_CANCELLED')
  }
  return guardError
}

function commandExitFailure(
  request: Extract<ValidatedWorkerRequest, { kind: 'command' }>,
  state: SpawnState,
  code: number | null,
): RenderError {
  const stderr = state.stderr.trim().slice(-MAX_STDERR_CHARS)
  if (code === 125) {
    return new RenderError(
      'RENDER_SANDBOX_UNAVAILABLE',
      '容器沙箱运行时执行失败',
      stderr.length > 0 ? stderr : 'SANDBOX_DRIVER:docker',
    )
  }
  if (code === 126 || code === 127) {
    return new RenderError(
      request.missingCode ?? 'RENDER_DEPENDENCY_MISSING',
      `缺少渲染依赖：${request.label}`,
      stderr.length > 0 ? stderr : undefined,
    )
  }
  return new RenderError(
    request.failureCode ?? 'RENDER_FAILED',
    `${request.label}失败（退出码 ${code ?? '未知'}）`,
    stderr.length > 0 ? stderr : undefined,
  )
}

export function commandFailure(
  request: Extract<ValidatedWorkerRequest, { kind: 'command' }>,
  state: SpawnState,
  code: number | null,
  guardError: RenderError | undefined,
): RenderError {
  return commandProcessFailure(request, state, guardError) ?? commandExitFailure(request, state, code)
}

export function streamFailure(
  request: Extract<ValidatedWorkerRequest, { kind: 'stream' }>,
  state: SpawnState,
  guardError: RenderError | undefined,
): RenderError | undefined {
  if (state.spawnError !== undefined) {
    return new RenderError(
      'RENDER_SANDBOX_UNAVAILABLE',
      '无法启动容器沙箱运行时',
      `SANDBOX_DRIVER:docker:${state.spawnError.message}`,
    )
  }
  if (state.timedOut) return new RenderError('RENDER_TIMEOUT', `${request.label}超时`)
  if (state.exceeded) return new RenderError('RENDER_FAILED', 'Chromium 输出超过大小上限')
  if (state.cancelled) {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程已取消任务', 'WORKER_CANCELLED')
  }
  return guardError
}

async function probeSocket(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const socket = connect(socketPath)
    const finish = (active: boolean): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(active)
    }
    const timer = setTimeout(() => finish(false), SOCKET_PROBE_MS)
    socket.once('connect', () => {
      clearTimeout(timer)
      finish(true)
    })
    socket.once('error', () => {
      clearTimeout(timer)
      finish(false)
    })
  })
}

export async function prepareSocketPath(socketPath: string): Promise<void> {
  await mkdir(dirname(socketPath), { recursive: true, mode: 0o700 })
  let existing
  try {
    existing = await lstat(socketPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法检查渲染工作进程套接字', 'WORKER_SOCKET:stat')
  }
  if (!existing.isSocket()) {
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程套接字路径被占用', 'WORKER_SOCKET:occupied')
  }
  if (await probeSocket(socketPath)) {
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程套接字已有进程监听', 'WORKER_SOCKET:in-use')
  }
  await unlink(socketPath).catch(() => {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法清理过期渲染工作进程套接字', 'WORKER_SOCKET:unlink')
  })
}

export async function realpathIfExists(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch {
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作根目录不可用', 'WORKER_WORK_ROOT')
  }
}
