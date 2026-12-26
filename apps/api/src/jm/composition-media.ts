import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.ts'
import { isRenderError } from '../render/errors.ts'
import { resolveTools } from '../render/engine-support.ts'
import { probeMediaFile, type ProbedMedia } from '../render/media.ts'
import { runSandboxCommand } from '../render/process.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../render/scratch.ts'
import type { SandboxJob } from '../render/sandbox-types.ts'
import { concatArgs } from './composition-media-args.ts'
import { JM_COMPOSITION_FORMAT } from './composition-policy.ts'
import {
  compositionTimingOf,
  validateCompositionInputs,
  validateCompositionOutput,
  type CompositionClipProbe,
} from './composition-validation.ts'
import { JmError } from './errors.ts'
import { downloadVersionBytes } from './review-media.ts'
import type { JmSegmentVersionRecord } from './segment-types.ts'
import type { JmFinalCompositionSource } from './composition-types.ts'

const PROBE_TIMEOUT_MS = 30_000
const CONCAT_TIMEOUT_MS = 60_000
const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024

type ComposedMediaOutput = {
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  videoCodec: string
  pixelFormat: string
  audioCodec: string
  audioChannels: number
  audioSampleRate: number
}

export type ComposedMedia = {
  bytes: Buffer
  sha256: string
  output: ComposedMediaOutput
  sources: JmFinalCompositionSource[]
}

type CompositionContext = {
  inputDir: string
  workDir: string
  env: NodeJS.ProcessEnv
  tools: Tools
  job: SandboxJob
}

type Tools = ReturnType<typeof resolveTools>

type PreparedSource = {
  version: JmSegmentVersionRecord
  path: string
  clip: CompositionClipProbe
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

type VideoClipFields = Pick<
  CompositionClipProbe,
  'width' | 'height' | 'fps' | 'frameCount' | 'hasVideo' | 'videoCodec' | 'pixelFormat'
>

type AudioClipFields = Pick<
  CompositionClipProbe,
  'hasAudio' | 'audioCodec' | 'audioSampleRate' | 'audioChannels'
>

function videoProbeOf(video: ProbedMedia['video'], durationSeconds: number): VideoClipFields {
  if (video === null) {
    return {
      width: 0,
      height: 0,
      fps: 0,
      frameCount: Math.round(durationSeconds * JM_COMPOSITION_FORMAT.fps),
      hasVideo: false,
      videoCodec: null,
      pixelFormat: null,
    }
  }
  return {
    width: video.width,
    height: video.height,
    fps: round3(video.frameRate),
    frameCount: video.frameCount ?? Math.round(durationSeconds * JM_COMPOSITION_FORMAT.fps),
    hasVideo: true,
    videoCodec: video.codec,
    pixelFormat: video.pixelFormat,
  }
}

function audioProbeOf(audio: ProbedMedia['audio']): AudioClipFields {
  return {
    hasAudio: audio !== null,
    audioCodec: audio?.codec ?? null,
    audioSampleRate: audio?.sampleRate ?? null,
    audioChannels: audio?.channels ?? null,
  }
}

type StreamStarts = Pick<CompositionClipProbe, 'videoStartSeconds' | 'audioStartSeconds'>

// 共用媒体探测只返回时长。单独读取起点，让两个流共用画面的时间原点。
async function streamStarts(path: string, context: CompositionContext): Promise<StreamStarts> {
  const result = await runSandboxCommand({
    command: context.tools.ffprobePath,
    toolRole: 'ffprobe',
    job: context.job,
    args: [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-show_entries',
      'stream=codec_type,start_time',
      '-of',
      'csv=p=0',
      path,
    ],
    env: context.env,
    timeoutMs: PROBE_TIMEOUT_MS,
    label: '合成音画起点探测',
    failureCode: 'RENDER_INPUT_MISMATCH',
  })
  const rows = result.stdout.toString('utf8').split('\n')
  function startOf(kind: string): number | null {
    const raw = rows.find((row) => row.startsWith(kind + ','))?.split(',')[1]
    return raw && Number.isFinite(Number(raw)) ? Number(raw) : null
  }
  const videoStartSeconds = startOf('video')
  if (videoStartSeconds === null) throw new Error('无法确定画面起点')
  return { videoStartSeconds, audioStartSeconds: startOf('audio') }
}

function clipProbeOf(probe: ProbedMedia, starts: StreamStarts): CompositionClipProbe {
  const durationSeconds = round3(probe.video?.durationSeconds ?? 0)
  return {
    ...starts,
    containerDurationSeconds: probe.durationSeconds,
    audioDurationSeconds: probe.audio?.durationSeconds ?? null,
    durationSeconds,
    ...videoProbeOf(probe.video, durationSeconds),
    ...audioProbeOf(probe.audio),
  }
}

async function probeFile(
  path: string,
  context: CompositionContext,
  countFrames: boolean,
): Promise<ProbedMedia> {
  return probeMediaFile({
    path,
    job: context.job,
    deps: { ffmpegPath: context.tools.ffmpegPath, ffprobePath: context.tools.ffprobePath },
    env: context.env,
    timeoutMs: PROBE_TIMEOUT_MS,
    countFrames,
    invalidCode: 'RENDER_INPUT_MISMATCH',
  })
}

async function probeSource(
  path: string,
  index: number,
  context: CompositionContext,
): Promise<CompositionClipProbe> {
  try {
    return clipProbeOf(await probeFile(path, context, false), await streamStarts(path, context))
  } catch (error) {
    if (
      isRenderError(error) &&
      (error.code === 'RENDER_DEPENDENCY_MISSING' ||
        error.code === 'RENDER_TIMEOUT' ||
        error.code === 'RENDER_SANDBOX_UNAVAILABLE' ||
        error.code === 'RENDER_PATH_FORBIDDEN')
    ) {
      throw new JmError('JM_COMPOSITION_FAILED', '服务端视频工具不可用，请稍后重试')
    }
    throw new JmError('JM_COMPOSITION_MEDIA_INVALID', `第${index + 1}段视频无法解析`)
  }
}

async function prepareSource(input: {
  platform: PlatformAssetsClient
  caller: PlatformCaller
  version: JmSegmentVersionRecord
  index: number
  context: CompositionContext
}): Promise<PreparedSource> {
  const { platform, caller, version, index, context } = input
  const bytes = await downloadVersionBytes(platform, caller, version.platformVersionId, {
    sha256: version.sha256,
    byteSize: version.byteSize,
  })
  const path = join(context.inputDir, `source-${index}.mp4`)
  await writeFile(path, bytes)
  const clip = await probeSource(path, index, context)
  return { version, path, clip }
}

async function decodeOutput(outputPath: string, context: CompositionContext): Promise<void> {
  await runSandboxCommand({
    command: context.tools.ffmpegPath,
    toolRole: 'ffmpeg',
    job: context.job,
    args: ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file', '-i', outputPath, '-f', 'null', '-'],
    env: context.env,
    timeoutMs: CONCAT_TIMEOUT_MS,
    label: '成片解码校验',
    maxOutputBytes: 1024 * 1024,
  })
}

async function runConcat(
  sources: readonly PreparedSource[],
  outputPath: string,
  context: CompositionContext,
): Promise<void> {
  try {
    await runSandboxCommand({
      command: context.tools.ffmpegPath,
      toolRole: 'ffmpeg',
      job: context.job,
      args: concatArgs(sources, outputPath),
      env: context.env,
      timeoutMs: CONCAT_TIMEOUT_MS,
      label: '成片视频合成',
      maxOutputBytes: 2 * 1024 * 1024,
    })
    await decodeOutput(outputPath, context)
  } catch (error) {
    if (error instanceof JmError) throw error
    throw new JmError('JM_COMPOSITION_FAILED', '成片视频合成失败，请稍后重试')
  }
}

async function readOutput(
  outputPath: string,
  sources: readonly PreparedSource[],
  context: CompositionContext,
): Promise<ComposedMedia> {
  let bytes: Buffer
  let probe: ProbedMedia
  let outputClip: CompositionClipProbe
  try {
    bytes = await readFile(outputPath)
    probe = await probeFile(outputPath, context, true)
    outputClip = clipProbeOf(probe, await streamStarts(outputPath, context))
  } catch {
    throw new JmError('JM_COMPOSITION_FAILED', '成片文件读取失败，请稍后重试')
  }
  if (bytes.length === 0 || bytes.length > MAX_SOURCE_BYTES) {
    throw new JmError('JM_COMPOSITION_FAILED', '成片文件大小异常')
  }
  const validation = validateCompositionOutput(
    outputClip,
    sources.map((source) => source.clip),
  )
  if (!validation.ok) {
    throw new JmError('JM_COMPOSITION_FAILED', validation.reason)
  }
  const video = probe.video
  const audio = probe.audio
  if (!video || !audio || !video.pixelFormat) {
    throw new JmError('JM_COMPOSITION_FAILED', '成片媒体信息不完整')
  }
  return {
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    output: {
      durationSeconds: outputClip.durationSeconds,
      width: outputClip.width,
      height: outputClip.height,
      fps: Math.round(outputClip.fps),
      frameCount: outputClip.frameCount,
      videoCodec: video.codec,
      pixelFormat: video.pixelFormat,
      audioCodec: audio.codec,
      audioChannels: audio.channels,
      audioSampleRate: audio.sampleRate,
    },
    sources: sources.map((source) => sourceSnapshot(source)),
  }
}

function sourceSnapshot(source: PreparedSource): JmFinalCompositionSource {
  const { version, clip } = source
  return {
    index: version.segmentIndex,
    versionId: version.id,
    versionNumber: version.versionNumber,
    fileName: version.fileName,
    contentType: version.contentType,
    byteSize: version.byteSize,
    sha256: version.sha256,
    durationSeconds: clip.durationSeconds,
    width: clip.width,
    height: clip.height,
    fps: Math.round(clip.fps),
    frameCount: clip.frameCount,
    hasAudio: clip.hasAudio,
  }
}

async function prepareSources(input: {
  platform: PlatformAssetsClient
  caller: PlatformCaller
  versions: readonly JmSegmentVersionRecord[]
  context: CompositionContext
}): Promise<PreparedSource[]> {
  const prepared: PreparedSource[] = []
  for (const [index, version] of input.versions.entries()) {
    prepared.push(
      await prepareSource({
        platform: input.platform,
        caller: input.caller,
        version,
        index,
        context: input.context,
      }),
    )
  }
  const validation = validateCompositionInputs(prepared.map((source) => source.clip))
  if (!validation.ok) {
    throw new JmError('JM_COMPOSITION_MEDIA_INVALID', validation.reason)
  }
  return prepared
}

function compositionContextOf(scratch: SandboxScratch): CompositionContext {
  return {
    inputDir: scratch.inputDir,
    workDir: scratch.workDir,
    env: buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    }),
    tools: resolveTools(undefined),
    job: createSandboxJob(scratch),
  }
}

export async function composeSegmentMedia(input: {
  platform: PlatformAssetsClient
  caller: PlatformCaller
  versions: readonly JmSegmentVersionRecord[]
}): Promise<ComposedMedia> {
  if (input.versions.length === 0) {
    throw new JmError('JM_SEGMENTS_INVALID', '任务还没有可合成的片段')
  }
  const scratch = await createSandboxScratch()
  try {
    const context = compositionContextOf(scratch)
    const sources = await prepareSources({
      platform: input.platform,
      caller: input.caller,
      versions: input.versions,
      context,
    })
    const timing = compositionTimingOf(sources.map((source) => source.clip))
    if (timing.durationSeconds <= 0 || timing.expectedFrameCount <= 0) {
      throw new JmError('JM_COMPOSITION_MEDIA_INVALID', '片段总时长无效')
    }
    const outputPath = join(context.workDir, 'final.mp4')
    await runConcat(sources, outputPath, context)
    return await readOutput(outputPath, sources, context)
  } catch (error) {
    if (isRenderError(error)) {
      throw new JmError('JM_COMPOSITION_FAILED', '服务端视频工具不可用，请稍后重试')
    }
    throw error
  } finally {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  }
}
