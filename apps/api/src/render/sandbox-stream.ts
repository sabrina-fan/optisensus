import { spawn, type ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { assertSandboxEnv } from './sandbox-policy.ts'
import { renderFail } from './errors.ts'
import type { SandboxToolRole } from './sandbox-config.ts'
import type { SandboxJob } from './sandbox-types.ts'
import {
  SANDBOX_CONTAINER_LABEL,
  SANDBOX_JOB_LABEL_PREFIX,
  containerCommand,
  createContainerName,
  dockerCliArgs,
  dockerCliEnv,
  dockerSandboxRunArgs,
  forceRemoveContainer,
  prepareDockerMounts,
} from './sandbox-docker.ts'
import { terminateProcessTree } from './sandbox-capture.ts'

export type SandboxStreamSpec = {
  toolRole: SandboxToolRole
  command: string
  args: readonly string[]
  env: NodeJS.ProcessEnv
  cwd?: string
}

export type SandboxStream = {
  child: ChildProcess
  writable: Writable
  readable: Readable
  stderr: Readable
  cleanup(): Promise<void>
}

function asReadable(stream: unknown): Readable {
  return stream as Readable
}

function asWritable(stream: unknown): Writable {
  return stream as Writable
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    const finish = (exited: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(exited)
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    child.once('exit', () => finish(true))
  })
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  terminateProcessTree(child, 'SIGTERM')
  if (await waitForExit(child, 300)) return
  terminateProcessTree(child, 'SIGKILL')
  await waitForExit(child, 1_000)
}

function createLocalStream(job: SandboxJob, spec: SandboxStreamSpec, args: readonly string[]): SandboxStream {
  const child = spawn(spec.command, [...args], {
    env: spec.env,
    ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  })
  let cleanupPromise: Promise<void> | undefined
  return {
    child,
    writable: asWritable(child.stdio[3]),
    readable: asReadable(child.stdio[4]),
    stderr: asReadable(child.stderr),
    cleanup() {
      if (cleanupPromise !== undefined) return cleanupPromise
      cleanupPromise = stopChild(child)
      return cleanupPromise
    },
  }
}

async function createDockerStream(
  job: SandboxJob,
  spec: SandboxStreamSpec,
  args: readonly string[],
): Promise<SandboxStream> {
  const { config } = job
  if (config.image === undefined) {
    renderFail(
      'RENDER_SANDBOX_UNAVAILABLE',
      '容器渲染沙箱缺少镜像配置',
      'CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE',
    )
  }
  await prepareDockerMounts(job.mounts)
  const containerName = createContainerName(job.id)
  const tool = containerCommand(config, {
    toolRole: spec.toolRole,
    command: spec.command,
    label: 'Chromium',
  })
  const command = ['/bin/sh', '-c', 'exec "$@" 3<&0 4>&1', 'sh', tool, ...job.mapArgs(args)]
  const dockerArgs = dockerCliArgs(
    config,
    dockerSandboxRunArgs({
      image: config.image,
      mounts: job.mounts,
      command,
      containerName,
      stdin: true,
      workdir: '/tmp',
      labels: [SANDBOX_CONTAINER_LABEL, `${SANDBOX_JOB_LABEL_PREFIX}${job.id}`],
    }),
  )
  const child = spawn(config.dockerBin, dockerArgs, {
    env: dockerCliEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  })
  let cleanupPromise: Promise<void> | undefined
  return {
    child,
    writable: asWritable(child.stdin),
    readable: asReadable(child.stdout),
    stderr: asReadable(child.stderr),
    cleanup() {
      if (cleanupPromise !== undefined) return cleanupPromise
      cleanupPromise = (async () => {
        child.stdin?.end()
        await stopChild(child)
        await forceRemoveContainer(config, containerName, true).catch(() => undefined)
      })()
      return cleanupPromise
    },
  }
}

export async function spawnSandboxStream(job: SandboxJob, spec: SandboxStreamSpec): Promise<SandboxStream> {
  assertSandboxEnv(spec.env)
  if (job.config.driver === 'docker') return createDockerStream(job, spec, spec.args)
  return createLocalStream(job, spec, job.mapArgs(spec.args))
}
