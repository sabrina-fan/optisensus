import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveTools } from '../render/engine-support.js'
import { isRenderError } from '../render/errors.js'
import { probeMediaFile, type ProbedMedia } from '../render/media.js'
import { runSandboxCommand } from '../render/process.js'
import { buildSandboxEnv } from '../render/sandbox-policy.js'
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

export type SandboxPaths = {
  tmpDir: string
  homeDir: string
  configDir: string
  cacheDir: string
}

export type Tools = ReturnType<typeof resolveTools>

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

export async function withSandbox<T>(
  bytes: Buffer,
  extension: string,
  operation: (inputPath: string, paths: SandboxPaths, env: NodeJS.ProcessEnv, tools: Tools) => Promise<T>,
): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'optisensus-jm-reference-'))
  try {
    const paths: SandboxPaths = {
      tmpDir: join(root, 'tmp'),
      homeDir: join(root, 'home'),
      configDir: join(root, 'config'),
      cacheDir: join(root, 'cache'),
    }
    await Promise.all(Object.values(paths).map((path) => mkdir(path, { recursive: true })))
    const inputPath = join(paths.tmpDir, `input${extension}`)
    await writeFile(inputPath, bytes)
    const tools = resolveTools(undefined)
    return await operation(inputPath, paths, buildSandboxEnv(paths), tools)
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function probeOrFail(
  inputPath: string,
  env: NodeJS.ProcessEnv,
  tools: Tools,
  label: string,
): Promise<ProbedMedia> {
  try {
    return await probeMediaFile({
      path: inputPath,
      deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
      env,
      timeoutMs: PROBE_TIMEOUT_MS,
      countFrames: false,
      invalidCode: 'RENDER_INPUT_MISMATCH',
    })
  } catch (error) {
    if (
      isRenderError(error) &&
      (error.code === 'RENDER_DEPENDENCY_MISSING' || error.code === 'RENDER_TIMEOUT')
    ) {
      processFailed('服务端媒体工具不可用，请稍后重试')
    }
    invalid(`${label}无法解析，请更换文件后重试`)
  }
}

export async function runFfmpeg(
  args: string[],
  env: NodeJS.ProcessEnv,
  tools: Tools,
  label: string,
): Promise<void> {
  try {
    await runSandboxCommand({
      command: tools.ffmpegPath,
      args,
      env,
      timeoutMs: ENCODE_TIMEOUT_MS,
      label,
    })
  } catch (error) {
    if (
      isRenderError(error) &&
      (error.code === 'RENDER_DEPENDENCY_MISSING' || error.code === 'RENDER_TIMEOUT')
    ) {
      processFailed('服务端媒体工具不可用，请稍后重试')
    }
    invalid(`${label}失败，请确认参考媒体可正常播放`)
  }
}
