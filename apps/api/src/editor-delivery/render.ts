import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { editorAssetKey } from '../editor/timeline.ts'
import { outputTimelineOf } from '../editor/pause-timeline.ts'
import type { EditorSnapshot } from '../editor/types.ts'
import { resolveTools } from '../render/engine-support.ts'
import { probeMediaFile, type ProbedMedia } from '../render/media.ts'
import { runSandboxCommand } from '../render/process.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../render/scratch.ts'
import { buildRenderArgs } from './render-plan.ts'
import type { VideoOutput } from './types.ts'

export type ProjectVideoRenderInput = {
  mix?: Buffer | undefined
  snapshot: EditorSnapshot
  output?: VideoOutput | undefined
  assets: ReadonlyMap<string, Buffer>
}

const RENDER_TIMEOUT_MS = 90_000
const SAFE_EXTENSIONS = new Set(['mp4', 'mov', 'm4v', 'webm', 'mkv', 'png', 'jpg', 'jpeg', 'webp', 'gif'])

function extensionOf(fileName: string, kind: 'image' | 'video'): string {
  const match = /\.([A-Za-z0-9]{1,8})$/u.exec(fileName)
  const extension = match?.[1]?.toLowerCase()
  if (extension && SAFE_EXTENSIONS.has(extension)) return extension
  return kind === 'image' ? 'png' : 'mp4'
}

function sandboxEnv(scratch: SandboxScratch): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

async function writeInputFiles(
  scratch: SandboxScratch,
  snapshot: EditorSnapshot,
  assets: ReadonlyMap<string, Buffer>,
  mix?: Buffer,
): Promise<{ sourcePath: string; replacementPaths: string[] }> {
  const source = snapshot.source.asset
  const sourceBytes = mix ?? assets.get(editorAssetKey(source.assetId, source.versionId))
  if (!sourceBytes) throw new Error('源素材字节缺失')
  const sourcePath = join(
    scratch.inputDir,
    mix ? 'book-mix.mp4' : `source.${extensionOf(source.fileName, 'video')}`,
  )
  await writeFile(sourcePath, sourceBytes, { mode: 0o444 })
  const replacementPaths: string[] = []
  for (const [index, replacement] of snapshot.replacements.entries()) {
    const asset = replacement.asset
    const bytes = assets.get(editorAssetKey(asset.assetId, asset.versionId))
    if (!bytes) throw new Error('替换素材字节缺失')
    const path = join(scratch.inputDir, `replacement-${index + 1}.${extensionOf(asset.fileName, asset.kind)}`)
    await writeFile(path, bytes, { mode: 0o444 })
    replacementPaths.push(path)
  }
  return { sourcePath, replacementPaths }
}

function assertRenderedOutput(probe: ProbedMedia, { snapshot, output }: ProjectVideoRenderInput): void {
  const video = probe.video
  if (!video || !probe.audio) throw new Error('成片缺少视频或音轨')
  assertVideoFormat(video, output ?? snapshot.source)
  if (Math.abs(video.frameRate - snapshot.source.fps) > 0.02) {
    throw new Error('成片帧率与时间线不一致')
  }
  const frames = outputTimelineOf(snapshot).outputFrameCount
  if (output) assertDeliveryAudio(probe.audio, frames / snapshot.source.fps)
  if (video.frameCount === null ? output !== undefined : video.frameCount !== frames)
    throw new Error('成片帧数与时间线不一致')
}

function assertVideoFormat(
  video: NonNullable<ProbedMedia['video']>,
  size: { width: number; height: number },
) {
  if (video.codec !== 'h264' || video.pixelFormat !== 'yuv420p') {
    throw new Error('成片编码不符合约定')
  }
  if (video.width !== size.width || video.height !== size.height) {
    throw new Error('成片尺寸与导出规格不一致')
  }
}

function assertDeliveryAudio(audio: NonNullable<ProbedMedia['audio']>, seconds: number) {
  if (
    audio.codec !== 'aac' ||
    audio.sampleRate !== 48000 ||
    audio.channels !== 2 ||
    audio.durationSeconds === null ||
    Math.abs(audio.durationSeconds - seconds) > 0.1
  )
    throw new Error('成片音轨格式或时长异常')
}

async function renderInScratch(scratch: SandboxScratch, input: ProjectVideoRenderInput): Promise<Buffer> {
  const { snapshot } = input
  const env = sandboxEnv(scratch)
  const tools = resolveTools(undefined)
  const job = createSandboxJob(scratch)
  const { sourcePath, replacementPaths } = await writeInputFiles(scratch, snapshot, input.assets, input.mix)
  const sourceProbe = await probeMediaFile({
    path: sourcePath,
    job,
    deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env,
    timeoutMs: RENDER_TIMEOUT_MS,
    invalidCode: 'RENDER_INPUT_MISMATCH',
  })
  if (!sourceProbe.video) throw new Error('源素材不含视频流')
  const outputPath = join(scratch.outputDir, 'export-video.mp4')
  const args = buildRenderArgs({
    snapshot,
    sourcePath,
    output: input.output,
    bookMix: !!input.mix,
    replacementPaths,
    hasAudio: sourceProbe.audio !== null,
    outputPath,
  })
  await runSandboxCommand({
    command: tools.ffmpegPath,
    toolRole: 'ffmpeg',
    job,
    args,
    env,
    timeoutMs: RENDER_TIMEOUT_MS,
    label: 'ffmpeg 工程成片合成',
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
    maxOutputBytes: 1024 * 1024,
  })
  const outputProbe = await probeMediaFile({
    path: outputPath,
    job,
    deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env,
    timeoutMs: RENDER_TIMEOUT_MS,
    countFrames: true,
    invalidCode: 'RENDER_OUTPUT_INVALID',
  })
  assertRenderedOutput(outputProbe, input)
  return await readFile(outputPath)
}

export async function renderProjectVideo(input: ProjectVideoRenderInput): Promise<Buffer> {
  if (
    !input.output &&
    input.mix &&
    input.snapshot.replacements.length === 0 &&
    outputTimelineOf(input.snapshot).removedFrames === 0
  )
    return input.mix
  const scratch = await createSandboxScratch()
  try {
    return await renderInScratch(scratch, input)
  } finally {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  }
}
