import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveRenderWorkerConfig } from '../../src/render/worker-config.ts'
import { startRenderWorkerServer } from '../../src/render/worker-server.ts'

const SANDBOX_ENV_KEYS = [
  'OPTISENSUS_RENDER_SANDBOX_DRIVER',
  'OPTISENSUS_RENDER_SANDBOX_IMAGE',
  'OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT',
  'OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN',
  'OPTISENSUS_RENDER_SANDBOX_CHROMIUM_PATH',
  'OPTISENSUS_RENDER_SANDBOX_FFMPEG',
  'OPTISENSUS_RENDER_SANDBOX_FFPROBE',
  'OPTISENSUS_RENDER_SANDBOX_UID',
  'OPTISENSUS_RENDER_SANDBOX_GID',
  'OPTISENSUS_RENDER_WORK_ROOT',
  'OPTISENSUS_RENDER_WORKER_SOCKET',
] as const

export function cleanRuntimeEnv(overrides: Record<string, string | undefined> = {}): {
  NODE_ENV: string | undefined
} & Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    NODE_ENV: undefined,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: undefined,
    OPTISENSUS_RENDER_SANDBOX_IMAGE: undefined,
    OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: undefined,
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: undefined,
    OPTISENSUS_RENDER_SANDBOX_CHROMIUM_PATH: undefined,
    OPTISENSUS_RENDER_SANDBOX_FFMPEG: undefined,
    OPTISENSUS_RENDER_SANDBOX_FFPROBE: undefined,
    OPTISENSUS_RENDER_SANDBOX_UID: undefined,
    OPTISENSUS_RENDER_SANDBOX_GID: undefined,
    OPTISENSUS_RENDER_WORK_ROOT: undefined,
    OPTISENSUS_RENDER_WORKER_SOCKET: undefined,
    ...overrides,
  }
  return env as { NODE_ENV: string | undefined } & Record<string, string | undefined>
}

export async function withRuntimeEnv(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void> | void,
): Promise<void> {
  const keys = new Set<string>(['NODE_ENV', ...SANDBOX_ENV_KEYS])
  for (const key of Object.keys(overrides)) keys.add(key)
  const previous = new Map<string, string | undefined>()
  for (const key of keys) previous.set(key, process.env[key])
  for (const key of keys) {
    const value = overrides[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    await fn()
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

export function cleanChildEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TMPDIR: '/tmp',
    HOME: '/tmp',
    NODE_ENV: 'production',
    ...overrides,
  }
}

export function fakeDockerScript(dir: string): string {
  const script = join(dir, 'fake-docker.sh')
  writeFileSync(
    script,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$0.log"
env >> "$0.env"
printf 'fake-docker-ok'
`,
  )
  chmodSync(script, 0o755)
  return script
}

export function runLogOf(script: string): string[] {
  const log = `${script}.log`
  return existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line.length > 0)
    : []
}

export function tokenAfter(tokens: readonly string[], flag: string): string | undefined {
  const index = tokens.indexOf(flag)
  return index === -1 ? undefined : tokens[index + 1]
}

export type DockerRuntimeOptions = {
  workerEnv?: Record<string, string | undefined>
  workRoot?: string
}

export async function withDockerRuntime(
  script: string,
  fn: () => Promise<void> | void,
  options: DockerRuntimeOptions = {},
): Promise<void> {
  const ownsWorkRoot = options.workRoot === undefined
  const workRoot = options.workRoot ?? (await mkdtemp(join(tmpdir(), 'optisensus-rw-')))
  const socketPath = join(workRoot, 'worker.sock')
  const base = {
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: 'colima-optisensus',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
    OPTISENSUS_RENDER_SANDBOX_CHROMIUM_PATH: '/opt/test/chromium',
    OPTISENSUS_RENDER_WORK_ROOT: workRoot,
    OPTISENSUS_RENDER_WORKER_SOCKET: socketPath,
    AWS_SECRET_ACCESS_KEY: 'host-aws-secret',
    OPTISENSUS_SESSION_SECRET: 'host-session-secret',
  }
  const workerEnv: Record<string, string | undefined> = { ...base, ...options.workerEnv }
  const server = await startRenderWorkerServer(resolveRenderWorkerConfig(workerEnv))
  try {
    await withRuntimeEnv(cleanRuntimeEnv({ ...base, ...options.workerEnv }), fn)
  } finally {
    await server.close({ graceMs: 1_000 }).catch(() => undefined)
    if (ownsWorkRoot) {
      await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }
}
