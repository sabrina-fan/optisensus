import { isRenderError } from '../render/errors.ts'
import { remainingMs } from '../render/engine-support.ts'
import { probeMediaFile, type MediaToolDeps, type ProbedMedia } from '../render/media.ts'
import { runSandboxCommand } from '../render/process.ts'
import type { SandboxJob } from '../render/sandbox-types.ts'

export type MediaContext = {
  deps: MediaToolDeps
  env: NodeJS.ProcessEnv
  deadline: number
  job: SandboxJob
}

export async function ffmpegRun(ctx: MediaContext, args: readonly string[], label: string): Promise<void> {
  await runSandboxCommand({
    command: ctx.deps.ffmpegPath,
    toolRole: 'ffmpeg',
    job: ctx.job,
    args,
    env: ctx.env,
    timeoutMs: remainingMs(ctx.deadline, label),
    label,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
}

export async function probeMedia(ctx: MediaContext, path: string, countFrames = false): Promise<ProbedMedia> {
  return probeMediaFile({
    path,
    job: ctx.job,
    deps: ctx.deps,
    env: ctx.env,
    timeoutMs: remainingMs(ctx.deadline, '媒体探测'),
    countFrames,
    invalidCode: 'RENDER_FAILED',
  })
}

export function isTimeoutError(error: unknown): boolean {
  return isRenderError(error) && error.code === 'RENDER_TIMEOUT'
}
