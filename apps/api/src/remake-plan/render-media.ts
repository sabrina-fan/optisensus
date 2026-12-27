import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mixAudio } from '../popost/video-encode.ts'
import type { VoicePlan } from '../popost/voice-plan.ts'
import { probeMedia, type MediaContext } from '../popost/media-run.ts'
import { changeoverForShot, hasUsableDepthTrack } from './controls.ts'
import { RemakePlanError } from './errors.ts'
import { runAbortableFfmpeg, throwIfAborted } from './ffmpeg-abort.ts'
import { buildTransitionGraph, motionFilterForShot } from './render-filters.ts'
import type { RemakePlanSnapshot, RemakeShot } from './types.ts'

async function encodeSingleShot(input: {
  shot: RemakeShot
  outFrames: number
  sourceVideoPath: string
  replacementPath: string | null
  snapshot: RemakePlanSnapshot
  outPath: string
  ctx: MediaContext
  signal?: AbortSignal
}): Promise<boolean> {
  const { shot, snapshot } = input
  const useDepth = input.replacementPath !== null && hasUsableDepthTrack(shot)
  const motion = motionFilterForShot({
    shot,
    width: snapshot.width,
    height: snapshot.height,
    media: useDepth,
  })
  const padTail = Math.max(0, input.outFrames - shot.frames)
  // tpad 只在输入结束后补帧。先裁到本镜帧数，重叠段才定格本镜尾帧，而不是下一段画面。
  const hold = padTail > 0 ? `,tpad=stop_mode=clone:stop=${padTail}` : ''
  const vf = `fps=30,trim=end_frame=${shot.frames},setpts=PTS-STARTPTS,${motion}${hold}`
  const sourceArgs =
    input.replacementPath === null
      ? ['-ss', (shot.startFrame / 30).toFixed(6), '-i', input.sourceVideoPath]
      : shot.replacement?.kind === 'image'
        ? ['-loop', '1', '-framerate', '30', '-i', input.replacementPath]
        : ['-i', input.replacementPath]
  await runAbortableFfmpeg({
    ctx: input.ctx,
    signal: input.signal,
    label: `第 ${shot.index + 1} 镜渲染`,
    args: [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...sourceArgs,
      '-vf',
      vf,
      '-frames:v',
      String(input.outFrames),
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-an',
      '-movflags',
      '+faststart',
      input.outPath,
    ],
  })
  return useDepth
}

async function validateReplacementVideo(path: string, shot: RemakeShot, ctx: MediaContext): Promise<void> {
  const probe = await probeMedia(ctx, path)
  if (probe.video === null) {
    throw new RemakePlanError('REMAKE_MEDIA_INVALID', `第 ${shot.index + 1} 镜替换素材缺少视频流`)
  }
  if (probe.durationSeconds + 0.03 < shot.frames / 30) {
    throw new RemakePlanError(
      'REMAKE_MEDIA_TOO_SHORT',
      `第 ${shot.index + 1} 镜替换视频短于目标时长 ${(shot.frames / 30).toFixed(2)} 秒`,
    )
  }
}

async function encodeAllSegments(input: {
  snapshot: RemakePlanSnapshot
  sourceVideoPath: string
  replacementFiles: ReadonlyMap<number, string>
  workDir: string
  ctx: MediaContext
  signal?: AbortSignal | undefined
}): Promise<{ segmentPaths: string[]; segmentFrames: number[]; depthUsedShots: number[] }> {
  const depthUsedShots: number[] = []
  const segmentPaths: string[] = []
  const segmentFrames: number[] = []
  for (let i = 0; i < input.snapshot.shots.length; i += 1) {
    throwIfAborted(input.signal)
    const shot = input.snapshot.shots[i]!
    const replacementPath = input.replacementFiles.get(shot.index) ?? null
    if (replacementPath !== null && shot.replacement?.kind === 'video') {
      await validateReplacementVideo(replacementPath, shot, input.ctx)
    }
    const outFrames = shot.frames + (changeoverForShot(input.snapshot.shots, i + 1)?.frames ?? 0)
    const outPath = join(input.workDir, `shot-${i}.mp4`)
    const usedDepth = await encodeSingleShot({
      shot,
      outFrames,
      sourceVideoPath: input.sourceVideoPath,
      replacementPath,
      snapshot: input.snapshot,
      outPath,
      ctx: input.ctx,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    })
    if (usedDepth) depthUsedShots.push(shot.index + 1)
    segmentPaths.push(outPath)
    segmentFrames.push(outFrames)
  }
  return { segmentPaths, segmentFrames, depthUsedShots }
}

async function joinVideoSegments(input: {
  snapshot: RemakePlanSnapshot
  segmentPaths: readonly string[]
  segmentFrames: readonly number[]
  videoOnlyPath: string
  ctx: MediaContext
  signal?: AbortSignal | undefined
}): Promise<void> {
  if (input.segmentPaths.length === 1) {
    await writeFile(input.videoOnlyPath, await readFile(input.segmentPaths[0]!))
    return
  }
  const graph = buildTransitionGraph({ shots: input.snapshot.shots, segmentFrames: input.segmentFrames })
  await runAbortableFfmpeg({
    ctx: input.ctx,
    signal: input.signal,
    label: '镜头转场合成',
    args: [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...input.segmentPaths.flatMap((path) => ['-i', path]),
      '-filter_complex',
      graph.filterComplex,
      '-map',
      `[${graph.outLabel}]`,
      '-frames:v',
      String(input.snapshot.frames),
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-an',
      '-movflags',
      '+faststart',
      input.videoOnlyPath,
    ],
  })
}

function audioArgsFor(
  snapshot: RemakePlanSnapshot,
  sourceVideoPath: string,
  hasSourceAudio: boolean,
  totalSec: string,
  audioPath: string,
): { label: string; args: string[] } {
  const useOriginal = snapshot.audio.sound === 'original' && hasSourceAudio && snapshot.audio.volume > 0
  if (useOriginal) {
    const vol = (snapshot.audio.volume / 100).toFixed(4)
    const af = `volume=${vol},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${totalSec}`
    return {
      label: '原声音轨混音',
      args: [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        sourceVideoPath,
        '-vn',
        '-af',
        af,
        '-c:a',
        'pcm_s16le',
        '-ar',
        '48000',
        '-ac',
        '2',
        audioPath,
      ],
    }
  }
  return {
    label: '静音音轨生成',
    args: [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-t',
      totalSec,
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      audioPath,
    ],
  }
}

async function buildAudioTrack(input: {
  snapshot: RemakePlanSnapshot
  sourceVideoPath: string
  hasSourceAudio: boolean
  audioPath: string
  totalSec: string
  ctx: MediaContext
  signal?: AbortSignal | undefined
}): Promise<void> {
  const command = audioArgsFor(
    input.snapshot,
    input.sourceVideoPath,
    input.hasSourceAudio,
    input.totalSec,
    input.audioPath,
  )
  await runAbortableFfmpeg({ ctx: input.ctx, signal: input.signal, ...command })
}

async function extractShotThumbnails(input: {
  shots: readonly RemakeShot[]
  moviePath: string
  workDir: string
  ctx: MediaContext
  signal?: AbortSignal | undefined
}): Promise<{ id: string; fileName: string; bytes: Buffer }[]> {
  const pages: { id: string; fileName: string; bytes: Buffer }[] = []
  for (const shot of input.shots) {
    throwIfAborted(input.signal)
    const midFrame = Math.min(shot.endFrame - 1, shot.startFrame + Math.floor(shot.frames * 0.55))
    const fileName = `p${shot.index + 1}.png`
    const output = join(input.workDir, fileName)
    await runAbortableFfmpeg({
      ctx: input.ctx,
      signal: input.signal,
      label: `抽取第 ${shot.index + 1} 镜缩略图`,
      args: [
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
    })
    pages.push({ id: `p${shot.index + 1}`, fileName, bytes: await readFile(output) })
  }
  return pages
}

function muxMovieArgs(
  videoOnlyPath: string,
  audioPath: string,
  totalSec: string,
  moviePath: string,
): string[] {
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    videoOnlyPath,
    '-i',
    audioPath,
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
    totalSec,
    '-movflags',
    '+faststart',
    moviePath,
  ]
}

export async function renderReplicaMovie(input: {
  voices?: readonly VoicePlan[]
  snapshot: RemakePlanSnapshot
  sourceVideoPath: string
  hasSourceAudio: boolean
  replacementFiles: ReadonlyMap<number, string>
  workDir: string
  ctx: MediaContext
  signal?: AbortSignal
}): Promise<{
  moviePath: string
  pages: { id: string; fileName: string; bytes: Buffer }[]
  depthUsedShots: number[]
}> {
  const { snapshot, workDir, ctx, signal } = input
  const segments = await encodeAllSegments({
    snapshot,
    sourceVideoPath: input.sourceVideoPath,
    replacementFiles: input.replacementFiles,
    workDir,
    ctx,
    signal,
  })
  const videoOnlyPath = join(workDir, 'replica-video.mp4')
  await joinVideoSegments({ snapshot, ...segments, videoOnlyPath, ctx, signal })
  const totalSec = (snapshot.frames / 30).toFixed(6)
  let audioPath = join(workDir, 'replica-audio.wav')
  if (snapshot.audio.sound === 'dub') {
    throwIfAborted(signal)
    if (!input.voices || input.voices.length !== snapshot.shots.length)
      throw new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', '配音轨不完整')
    audioPath = await mixAudio({ voices: input.voices, workDir, ctx }, totalSec)
  } else
    await buildAudioTrack({
      snapshot,
      sourceVideoPath: input.sourceVideoPath,
      hasSourceAudio: input.hasSourceAudio,
      audioPath,
      totalSec,
      ctx,
      signal,
    })
  const moviePath = join(workDir, 'movie.mp4')
  await runAbortableFfmpeg({
    ctx,
    signal,
    label: '复刻成片封装',
    args: muxMovieArgs(videoOnlyPath, audioPath, totalSec, moviePath),
  })
  const pages = await extractShotThumbnails({ shots: snapshot.shots, moviePath, workDir, ctx, signal })
  return { moviePath, pages, depthUsedShots: segments.depthUsedShots }
}
