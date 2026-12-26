import { buildSandboxEnv } from './render/sandbox-policy.js'
import { isRenderError, type RenderErrorCode } from './render/errors.js'
import { resolveTools } from './render/engine-support.js'
import { probeMediaFile, type MediaToolDeps, type ProbedMedia } from './render/media.js'
import { runSandboxCommand } from './render/process.js'
import { createSandboxJob } from './render/sandbox-runtime.js'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from './render/scratch.js'
import type { SandboxJob } from './render/sandbox-types.js'
import { SoundError } from './sound/errors.js'
import type { SoundFrameSignature } from './sound/types.js'
import { decodeStereoPcm, frameSignatureOf } from './sound-media-support.js'

export const SAMPLE_RATE = 48000
export const CHANNELS = 2
export const MIN_STDOUT_BYTES = 8 * 1024 * 1024
export const MAX_PCM_STDOUT_BYTES = 512 * 1024 * 1024
const COMMAND_TIMEOUT_MS = 60_000

export type MediaEnv = {
  inputRoot: string
  workRoot: string
  env: NodeJS.ProcessEnv
  tools: MediaToolDeps
  job: SandboxJob
}

export type MediaWorkspace = {
  media: MediaEnv
  scratch: SandboxScratch
}

export function mapRenderError(
  error: unknown,
  code: 'SOUND_MEDIA_INVALID' | 'SOUND_OUTPUT_INVALID' | 'SOUND_RENDER_FAILED',
  label: string,
): never {
  if (isRenderError(error)) {
    throw new SoundError(code, `${label}失败（${error.code}）：${error.message}`)
  }
  throw error
}

function probeErrorCode(code: RenderErrorCode): 'SOUND_MEDIA_INVALID' | 'SOUND_OUTPUT_INVALID' {
  return code === 'RENDER_OUTPUT_INVALID' ? 'SOUND_OUTPUT_INVALID' : 'SOUND_MEDIA_INVALID'
}

export async function openMediaWorkspace(): Promise<MediaWorkspace> {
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
    return {
      scratch,
      media: {
        inputRoot: scratch.inputDir,
        workRoot: scratch.workDir,
        env,
        tools: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
        job,
      },
    }
  } catch (error) {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
    if (isRenderError(error)) {
      throw new SoundError('SOUND_RENDER_FAILED', `音效工作区初始化失败（${error.code}）：${error.message}`)
    }
    throw error
  }
}

export async function closeMediaWorkspace(workspace: MediaWorkspace): Promise<void> {
  await cleanupSandboxScratch(workspace.scratch).catch(() => undefined)
}

async function runFfmpeg(
  media: MediaEnv,
  args: readonly string[],
  options: {
    label: string
    maxOutputBytes?: number
    errorCode: 'SOUND_MEDIA_INVALID' | 'SOUND_OUTPUT_INVALID' | 'SOUND_RENDER_FAILED' | 'SOUND_VOICE_MISSING'
  },
): Promise<Buffer> {
  try {
    const result = await runSandboxCommand({
      command: media.tools.ffmpegPath,
      toolRole: 'ffmpeg',
      job: media.job,
      args,
      env: media.env,
      timeoutMs: COMMAND_TIMEOUT_MS,
      label: options.label,
      ...(options.maxOutputBytes === undefined ? {} : { maxOutputBytes: options.maxOutputBytes }),
    })
    return result.stdout
  } catch (error) {
    if (isRenderError(error)) {
      throw new SoundError(options.errorCode, `${options.label}失败（${error.code}）：${error.message}`)
    }
    throw error
  }
}

export async function probe(media: MediaEnv, path: string, output: boolean): Promise<ProbedMedia> {
  try {
    return await probeMediaFile({
      path,
      job: media.job,
      deps: media.tools,
      env: media.env,
      timeoutMs: COMMAND_TIMEOUT_MS,
      countFrames: true,
      invalidCode: output ? 'RENDER_OUTPUT_INVALID' : 'RENDER_INPUT_MISMATCH',
    })
  } catch (error) {
    if (isRenderError(error)) {
      throw new SoundError(
        probeErrorCode(error.code),
        `${output ? '输出探测' : '源视频探测'}失败：${error.message}`,
      )
    }
    throw error
  }
}

export function pcmCap(durationSeconds: number): number {
  const expected = Math.ceil((durationSeconds + 1) * SAMPLE_RATE * CHANNELS * 4) + 1024 * 1024
  return Math.min(MAX_PCM_STDOUT_BYTES, Math.max(MIN_STDOUT_BYTES, expected))
}

export async function decodePcm(
  media: MediaEnv,
  inputPath: string,
  options: {
    label: string
    maxOutputBytes: number
    errorCode: 'SOUND_VOICE_MISSING' | 'SOUND_RENDER_FAILED'
  },
): Promise<Float32Array> {
  const stdout = await runFfmpeg(
    media,
    [
      '-v',
      'error',
      '-nostdin',
      '-protocol_whitelist',
      'file',
      '-i',
      inputPath,
      '-map',
      '0:a:0',
      '-vn',
      '-f',
      'f32le',
      '-acodec',
      'pcm_f32le',
      '-ac',
      String(CHANNELS),
      '-ar',
      String(SAMPLE_RATE),
      '-',
    ],
    { label: options.label, maxOutputBytes: options.maxOutputBytes, errorCode: options.errorCode },
  )
  const pcm = decodeStereoPcm(stdout)
  if (pcm.length === 0) throw new SoundError(options.errorCode, `${options.label}未读到音频样本。`)
  return pcm
}

export async function frameSignature(
  media: MediaEnv,
  outputPath: string,
  frameCount: number,
): Promise<SoundFrameSignature> {
  const stdout = await runFfmpeg(
    media,
    [
      '-v',
      'error',
      '-nostdin',
      '-protocol_whitelist',
      'file',
      '-i',
      outputPath,
      '-map',
      '0:v:0',
      '-an',
      '-f',
      'framemd5',
      '-',
    ],
    {
      label: '输出帧清单',
      maxOutputBytes: Math.max(4 * 1024 * 1024, frameCount * 256),
      errorCode: 'SOUND_OUTPUT_INVALID',
    },
  )
  return frameSignatureOf(stdout)
}

export async function muxOutput(
  media: MediaEnv,
  sourcePath: string,
  wavPath: string,
  outputPath: string,
): Promise<void> {
  await runFfmpeg(
    media,
    [
      '-v',
      'error',
      '-nostdin',
      '-y',
      '-protocol_whitelist',
      'file',
      '-i',
      sourcePath,
      '-protocol_whitelist',
      'file',
      '-i',
      wavPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      String(SAMPLE_RATE),
      '-ac',
      String(CHANNELS),
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-fflags',
      '+bitexact',
      '-flags:v',
      '+bitexact',
      '-flags:a',
      '+bitexact',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      outputPath,
    ],
    { label: '封装混音视频', errorCode: 'SOUND_RENDER_FAILED' },
  )
}
