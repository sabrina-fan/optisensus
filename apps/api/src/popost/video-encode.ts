import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PopostError } from './errors.ts'
import { ffmpegRun, probeMedia, type MediaContext } from './media-run.ts'
import type { SceneCapture } from './scene-capture.ts'
import type { PopostSpec } from './types.ts'
import type { VisualPlan } from './visual-plan.ts'
import type { VoicePlan } from './voice-plan.ts'

export type EncodedPage = { id: string; fileName: string; bytes: Buffer }

export type EncodedMovie = {
  path: string
  bytes: Buffer
  width: number
  height: number
  fps: 30
  frames: number
  durationSeconds: number
  audio: { codec: 'aac'; sampleRate: 48000; channels: 2 }
}

export type VideoEncodeInput = {
  spec: PopostSpec
  voices: readonly VoicePlan[]
  visuals: readonly (VisualPlan | null)[]
  captures: readonly SceneCapture[]
  workDir: string
  ctx: MediaContext
}

type SegmentInput = {
  spec: PopostSpec
  voice: VoicePlan
  visual: VisualPlan | null
  capture: SceneCapture
  workDir: string
  ctx: MediaContext
}

function scaleFilter(spec: PopostSpec): string {
  return `scale=${spec.width}:${spec.height}:force_original_aspect_ratio=increase:out_range=tv,crop=${spec.width}:${spec.height},setsar=1`
}

function videoOutputArgs(frames: number): string[] {
  return [
    '-frames:v',
    String(frames),
    '-r',
    '30',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'veryfast',
    '-crf',
    '17',
    '-an',
    '-movflags',
    '+faststart',
  ]
}

async function encodePlainSegment(input: SegmentInput): Promise<void> {
  const { spec, voice, capture, workDir, ctx } = input
  if (capture.framesDir === null) throw new PopostError('POPOST_RENDER_FAILED', '缺少场景帧目录')
  const output = join(workDir, `segment-${voice.index}.mp4`)
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-framerate',
      '30',
      '-start_number',
      '0',
      '-i',
      join(capture.framesDir, 'frame-%05d.jpg'),
      '-vf',
      `${scaleFilter(spec)},format=yuv420p`,
      ...videoOutputArgs(voice.frames),
      output,
    ],
    `第 ${voice.index + 1} 段画面编码`,
  )
}

async function encodeOverlaySegment(input: SegmentInput): Promise<void> {
  const { spec, voice, visual, capture, workDir, ctx } = input
  if (visual === null || capture.overlayDir === null) {
    throw new PopostError('POPOST_RENDER_FAILED', '缺少场景叠加素材')
  }
  const output = join(workDir, `segment-${voice.index}.mp4`)
  const baseArgs =
    visual.kind === 'image'
      ? ['-loop', '1', '-framerate', '30', '-i', visual.assetPath]
      : ['-i', visual.assetPath]
  const filter =
    `[0:v]${scaleFilter(spec)},fps=30,format=yuv420p[bg];` +
    '[1:v]format=rgba[ov];[bg][ov]overlay=0:0:shortest=1,format=yuv420p[v]'
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...baseArgs,
      '-framerate',
      '30',
      '-start_number',
      '0',
      '-i',
      join(capture.overlayDir, 'frame-%05d.png'),
      '-filter_complex',
      filter,
      '-map',
      '[v]',
      ...videoOutputArgs(voice.frames),
      output,
    ],
    `第 ${voice.index + 1} 段画面合成`,
  )
}

async function encodeSegments(input: VideoEncodeInput): Promise<string[]> {
  const outputs: string[] = []
  for (let index = 0; index < input.voices.length; index += 1) {
    const voice = input.voices[index]!
    const visual = input.visuals[index] ?? null
    const capture = input.captures[index]!
    const segmentInput: SegmentInput = {
      spec: input.spec,
      voice,
      visual,
      capture,
      workDir: input.workDir,
      ctx: input.ctx,
    }
    if (visual === null) await encodePlainSegment(segmentInput)
    else await encodeOverlaySegment(segmentInput)
    outputs.push(join(input.workDir, `segment-${voice.index}.mp4`))
  }
  return outputs
}

function concatLine(path: string): string {
  return `file '${path.replaceAll("'", "'\\''")}'`
}

async function concatSegments(
  segments: readonly string[],
  workDir: string,
  ctx: MediaContext,
): Promise<string> {
  const listPath = join(workDir, 'segments.txt')
  const output = join(workDir, 'video-only.mp4')
  const mapped = segments.map((path) => concatLine(ctx.job.mapPath(path, 'concatSegment')))
  await writeFile(listPath, `${mapped.join('\n')}\n`, 'utf8')
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-c',
      'copy',
      '-an',
      '-movflags',
      '+faststart',
      output,
    ],
    '分段视频拼接',
  )
  return output
}

function audioTrackFilter(position: number, delayMs: number): string {
  return (
    `[${position}:a]aresample=48000,` +
    `aformat=sample_fmts=fltp:channel_layouts=stereo,` +
    `adelay=${delayMs}:all=1[a${position}]`
  )
}

async function mixSilence(workDir: string, total: string, ctx: MediaContext): Promise<string> {
  const output = join(workDir, 'mix.wav')
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-t',
      total,
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      output,
    ],
    '静音音轨生成',
  )
  return output
}

export async function mixAudio(
  input: Pick<VideoEncodeInput, 'voices' | 'workDir' | 'ctx'>,
  total: string,
): Promise<string> {
  const inputs: string[] = []
  const chains: string[] = []
  const labels: string[] = []
  const bed = input.voices[0]?.dub?.bed
  if (bed) {
    inputs.push('-i', bed)
    chains.push(audioTrackFilter(0, 0))
    labels.push('[a0]')
  }
  let startFrame = 0
  for (const voice of input.voices) {
    if (voice.wavPath !== null) {
      const position = inputs.length / 2
      inputs.push('-i', voice.wavPath)
      chains.push(audioTrackFilter(position, Math.round((startFrame / 30) * 1000)))
      labels.push(`[a${position}]`)
    }
    startFrame += voice.frames
  }
  if (inputs.length === 0) return mixSilence(input.workDir, total, input.ctx)
  const mixed =
    labels.length === 1
      ? `${labels[0]}apad`
      : `${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0,apad`
  const filter = `${chains.join(';')};${mixed},atrim=0:${total},asetpts=PTS-STARTPTS[out]`
  const output = join(input.workDir, 'mix.wav')
  await ffmpegRun(
    input.ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...inputs,
      '-filter_complex',
      filter,
      '-map',
      '[out]',
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      output,
    ],
    '旁白混音',
  )
  return output
}

async function muxMovie(
  videoOnly: string,
  audio: string,
  output: string,
  total: string,
  ctx: MediaContext,
): Promise<void> {
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      videoOnly,
      '-i',
      audio,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-b:a',
      '160k',
      '-t',
      total,
      '-movflags',
      '+faststart',
      output,
    ],
    '成片封装',
  )
}

function audioMatches(probe: Awaited<ReturnType<typeof probeMedia>>): boolean {
  const audio = probe.audio
  return audio !== null && audio.codec === 'aac' && audio.sampleRate === 48000 && audio.channels === 2
}

function videoMatches(
  probe: Awaited<ReturnType<typeof probeMedia>>,
  input: { spec: PopostSpec; frames: number },
): boolean {
  const video = probe.video
  return (
    video !== null &&
    video.codec === 'h264' &&
    video.width === input.spec.width &&
    video.height === input.spec.height &&
    video.pixelFormat === 'yuv420p' &&
    video.frameCount === input.frames &&
    Math.abs(video.frameRate - 30) < 0.01
  )
}

async function verifyMovie(input: {
  path: string
  spec: PopostSpec
  frames: number
  ctx: MediaContext
}): Promise<void> {
  const probe = await probeMedia(input.ctx, input.path, true)
  const expected = input.frames / 30
  if (Math.abs(probe.durationSeconds - expected) > 0.2) {
    throw new PopostError('POPOST_RENDER_FAILED', '输出时长与分镜不一致，请重新生成')
  }
  if (!videoMatches(probe, { spec: input.spec, frames: input.frames }) || !audioMatches(probe)) {
    throw new PopostError('POPOST_RENDER_FAILED', '成片规格校验失败，请重新生成')
  }
}

async function extractPages(input: {
  moviePath: string
  voices: readonly VoicePlan[]
  workDir: string
  ctx: MediaContext
}): Promise<EncodedPage[]> {
  const pages: EncodedPage[] = []
  let startFrame = 0
  for (const voice of input.voices) {
    const midFrame = startFrame + Math.floor(voice.frames * 0.62)
    startFrame += voice.frames
    const fileName = `p${voice.index + 1}.png`
    const output = join(input.workDir, fileName)
    await ffmpegRun(
      input.ctx,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        (midFrame / 30).toFixed(6),
        '-i',
        input.moviePath,
        '-frames:v',
        '1',
        '-vf',
        'scale=540:540:force_original_aspect_ratio=decrease',
        '-update',
        '1',
        output,
      ],
      `第 ${voice.index + 1} 页预览抽取`,
    )
    pages.push({ id: `p${voice.index + 1}`, fileName, bytes: await readFile(output) })
  }
  return pages
}

export async function encodeVideo(
  input: VideoEncodeInput,
): Promise<{ movie: EncodedMovie; pages: EncodedPage[] }> {
  const segments = await encodeSegments(input)
  const videoOnly = await concatSegments(segments, input.workDir, input.ctx)
  const totalFrames = input.voices.reduce((sum, voice) => sum + voice.frames, 0)
  const total = (totalFrames / 30).toFixed(6)
  const audio = await mixAudio(input, total)
  const moviePath = join(input.workDir, 'movie.mp4')
  await muxMovie(videoOnly, audio, moviePath, total, input.ctx)
  await verifyMovie({ path: moviePath, spec: input.spec, frames: totalFrames, ctx: input.ctx })
  const pages = await extractPages({
    moviePath,
    voices: input.voices,
    workDir: input.workDir,
    ctx: input.ctx,
  })
  const bytes = await readFile(moviePath)
  return {
    movie: {
      path: moviePath,
      bytes,
      width: input.spec.width,
      height: input.spec.height,
      fps: 30,
      frames: totalFrames,
      durationSeconds: Math.round((totalFrames / 30) * 1000) / 1000,
      audio: { codec: 'aac', sampleRate: 48000, channels: 2 },
    },
    pages,
  }
}
