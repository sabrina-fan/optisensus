import { spawn, type ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { assertSandboxEnv } from './sandbox-policy.ts'
import type { SandboxJob, SandboxStream, SandboxStreamSpec } from './sandbox-types.ts'
import { terminateProcessTree } from './sandbox-capture.ts'
import { spawnSandboxStreamViaWorker } from './worker-client.ts'

export type { SandboxStream, SandboxStreamSpec } from './sandbox-types.ts'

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

function createLocalStream(spec: SandboxStreamSpec, args: readonly string[]): SandboxStream {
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
    failure() {
      return undefined
    },
  }
}

export async function spawnSandboxStream(job: SandboxJob, spec: SandboxStreamSpec): Promise<SandboxStream> {
  assertSandboxEnv(spec.env)
  if (job.config.driver === 'docker') return spawnSandboxStreamViaWorker(job, spec, job.mapArgs(spec.args))
  return createLocalStream(spec, job.mapArgs(spec.args))
}
