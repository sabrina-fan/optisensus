import { defaultSandboxJob } from './sandbox-runtime.ts'
import { runSandboxCommandInJob, terminateProcessTree } from './sandbox-command.ts'
import type { SandboxCommandOptions, SandboxCommandResult } from './sandbox-types.ts'

export type { SandboxCommandOptions, SandboxCommandResult } from './sandbox-types.ts'
export { terminateProcessTree }

export async function runSandboxCommand(options: SandboxCommandOptions): Promise<SandboxCommandResult> {
  const job = options.job ?? defaultSandboxJob()
  return runSandboxCommandInJob(job, options)
}
