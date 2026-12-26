import { spawn, type ChildProcess } from 'node:child_process'
import { terminateProcessTree } from './sandbox-capture.ts'
import type { SandboxRuntimeConfig } from './sandbox-config.ts'

export type DockerQuietResult = { code: number | null; stdout: string; stderr: string }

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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function runDockerQuiet(
  config: SandboxRuntimeConfig,
  args: readonly string[],
  timeoutMs: number,
): Promise<DockerQuietResult> {
  return new Promise<DockerQuietResult>((resolve) => {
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
