import { randomBytes } from 'node:crypto'
import { resolveSandboxRuntimeConfig, type SandboxRuntimeConfig } from './sandbox-config.ts'
import { buildSandboxMounts, mapArgsToSandbox, mapHostPath } from './sandbox-job.ts'
import { runSandboxCommandInJob } from './sandbox-command.ts'
import type { SandboxDiskOptions } from './sandbox-disk.ts'
import type { SandboxCommandInput, SandboxJob, SandboxMount } from './sandbox-types.ts'
import type { SandboxScratch } from './scratch.ts'
import { launchSandboxChromium } from './chromium.ts'

export type SandboxJobOptions = {
  extraMounts?: readonly SandboxMount[]
  env?: NodeJS.ProcessEnv
  disk?: SandboxDiskOptions
}

function jobId(): string {
  return randomBytes(8).toString('hex')
}

function workerEnvOf(overrides: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  if (overrides !== undefined) {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete env[key]
      else env[key] = value
    }
  }
  return env
}

function buildJob(
  config: SandboxRuntimeConfig,
  mounts: readonly SandboxMount[],
  id: string,
  workerEnv: NodeJS.ProcessEnv,
  disk?: SandboxDiskOptions,
): SandboxJob {
  const job: SandboxJob = {
    config,
    mounts,
    id,
    workerEnv,
    ...(disk === undefined ? {} : { disk }),
    mapPath(hostPath, label) {
      return mapHostPath(config, mounts, hostPath, label)
    },
    mapArgs(args) {
      return mapArgsToSandbox(config, mounts, args)
    },
    runCommand(input: SandboxCommandInput) {
      return runSandboxCommandInJob(job, input)
    },
    launchChromium(input) {
      return launchSandboxChromium({ ...input, job })
    },
  }
  return job
}

export function createSandboxJob(scratch: SandboxScratch, options: SandboxJobOptions = {}): SandboxJob {
  const config = resolveSandboxRuntimeConfig(options.env ?? process.env)
  const mounts = buildSandboxMounts(scratch, options.extraMounts ?? [])
  return buildJob(config, mounts, jobId(), workerEnvOf(options.env), options.disk)
}

export function defaultSandboxJob(): SandboxJob {
  const config = resolveSandboxRuntimeConfig(process.env)
  return buildJob(config, [], jobId(), workerEnvOf(undefined))
}
