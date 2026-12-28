import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveTools } from '../render/engine-support.js'
import { isRenderError } from '../render/errors.js'
import { probeMediaFile, type ProbedMedia } from '../render/media.js'
import { runSandboxCommand } from '../render/process.js'
import { createSandboxJob } from '../render/sandbox-runtime.js'
import { buildSandboxEnv } from '../render/sandbox-policy.js'
import { cleanupSandboxScratch, createSandboxScratch } from '../render/scratch.js'
import type { SandboxJob } from '../render/sandbox-types.js'
import { JmError } from './errors.js'
import type { CropRegion, TrimRange } from './reference-policy.js'

const PROBE_TIMEOUT_MS = 30_000
const ENCODE_TIMEOUT_MS = 60_000

export type ProcessedReferenceMedia = {
  bytes: Buffer
  sha256: string
  kind: 'video' | 'image'
  contentType: string
  fileName: string
  width: number
  height: number
  audio: boolean | null
  version: string
  crop: CropRegion
  trim: TrimRange | null
}

export type SandboxContext = {
  inputPath: string
  workDir: string
  env: NodeJS.ProcessEnv
  tools: Tools
  job: SandboxJob
}

type Tools = ReturnType<typeof resolveTools>

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function evenCeil(value: number): number {
  return Math.ceil((value - 1e-6) / 2) * 2
}

export function invalid(message: string): never {
  throw new JmError('JM_REFERENCE_INVALID', message)
}

function processFailed(message: string): never {
  throw new JmError('JM_REFERENCE_PROCESS_FAILED', message)
}

function toolUnavailable(error: unknown): boolean {
  return (
    isRenderError(error) &&
    (error.code === 'RENDER_DEPENDENCY_MISSING' ||
      error.code === 'RENDER_TIMEOUT' ||
      error.code === 'RENDER_SANDBOX_UNAVAILABLE' ||
      error.code === 'RENDER_PATH_FORBIDDEN')
  )
}

export async function withSandbox<T>(
  bytes: Buffer | AsyncIterable<Uint8Array>,
  extension: string,
  operation: (context: SandboxContext) => Promise<T>,
): Promise<T> {
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    const tools = resolveTools(undefined)
    const env = buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    })
    const inputPath = join(scratch.inputDir, `input${extension}`)
    await writeFile(inputPath, bytes)
    return await operation({ inputPath, workDir: scratch.workDir, env, tools, job })
  } catch (error) {
    if (isRenderError(error)) processFailed('服务端媒体工具不可用，请稍后重试')
    throw error
  } finally {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  }
}

export async function probeOrFail(
  inputPath: string,
  context: SandboxContext,
  label: string,
): Promise<ProbedMedia> {
  try {
    return await probeMediaFile({
      path: inputPath,
      job: context.job,
      deps: { ffmpegPath: context.tools.ffmpegPath, ffprobePath: context.tools.ffprobePath },
      env: context.env,
      timeoutMs: PROBE_TIMEOUT_MS,
      countFrames: false,
      invalidCode: 'RENDER_INPUT_MISMATCH',
    })
  } catch (error) {
    if (toolUnavailable(error)) processFailed('服务端媒体工具不可用，请稍后重试')
    invalid(`${label}无法解析，请更换文件后重试`)
  }
}

export async function runFfmpeg(args: string[], context: SandboxContext, label: string): Promise<void> {
  try {
    await runSandboxCommand({
      command: context.tools.ffmpegPath,
      toolRole: 'ffmpeg',
      job: context.job,
      args,
      env: context.env,
      timeoutMs: ENCODE_TIMEOUT_MS,
      label,
    })
  } catch (error) {
    if (toolUnavailable(error)) processFailed('服务端媒体工具不可用，请稍后重试')
    invalid(`${label}失败，请确认参考媒体可正常播放`)
  }
}
