import type { FrameControllerOptions } from './frame-jobs-controller-types.ts'
import { FrameRecoveryOps } from './frame-jobs-runtime-recovery.ts'
import type { FrameRuntimeCallbacks } from './frame-jobs-runtime-core.ts'
import { FrameRuntimeCore } from './frame-jobs-runtime-core.ts'
import { FrameStreamOps } from './frame-jobs-runtime-stream.ts'
import { FrameSubmitOps } from './frame-jobs-runtime-submit.ts'

export type FrameJobsRuntime = {
  readonly core: FrameRuntimeCore
  readonly stream: FrameStreamOps
  readonly recovery: FrameRecoveryOps
  readonly submit: FrameSubmitOps
}

export function createFrameJobsRuntime(
  options: FrameControllerOptions,
  callbacks: FrameRuntimeCallbacks,
): FrameJobsRuntime {
  const core = new FrameRuntimeCore(options, callbacks)
  const stream = new FrameStreamOps(core)
  const recovery = new FrameRecoveryOps(core, stream)
  const submit = new FrameSubmitOps(core, stream, recovery)
  return { core, stream, recovery, submit }
}
