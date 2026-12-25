import { randomBytes } from 'node:crypto'
import { resolveSandboxRuntimeConfig, type SandboxRuntimeConfig } from './sandbox-config.ts'
import { buildSandboxMounts, mapArgsToSandbox, mapHostPath } from './sandbox-job.ts'
import { runSandboxCommandInJob } from './sandbox-command.ts'
import type { SandboxCommandInput, SandboxJob, SandboxMount } from './sandbox-types.ts'
import type { SandboxScratch } from './scratch.ts'
import { launchSandboxChromium } from './chromium.ts'

export type SandboxJobOptions = {
  extraMounts?: readonly SandboxMount[]
  env?: NodeJS.ProcessEnv
}

function jobId(): string {
  return randomBytes(8).toString('hex')
}

function buildJob(config: SandboxRuntimeConfig, mounts: readonly SandboxMount[], id: string): SandboxJob {
  const job: SandboxJob = {
    config,
    mounts,
    id,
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
  return buildJob(config, mounts, jobId())
}

export function defaultSandboxJob(): SandboxJob {
  const config = resolveSandboxRuntimeConfig(process.env)
  return buildJob(config, [], jobId())
}
