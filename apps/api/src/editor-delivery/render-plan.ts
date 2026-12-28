import { outputTimelineOf, type OutputTimeline } from '../editor/pause-timeline.ts'
import type { EditorReplacement, EditorSnapshot } from '../editor/types.ts'
import type { VideoOutput } from './types.ts'

export type RenderPlanInput = {
  snapshot: EditorSnapshot
  output?: VideoOutput | undefined
  sourcePath: string
  replacementPaths: readonly string[]
  bookMix?: boolean
  hasAudio: boolean
  outputPath: string
}

function secondsOf(frames: number, fps: number): string {
  return (frames / fps).toFixed(6)
}

function fitFilter(snapshot: EditorSnapshot): string {
  const { width, height, fps } = snapshot.source
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps},setsar=1`
  )
}

function inputArgsOf(kind: 'image' | 'video', path: string, fps: number, duration: string): string[] {
  const loop =
    kind === 'image' ? ['-loop', '1', '-framerate', String(fps), '-t', duration] : ['-stream_loop', '-1']
  return ['-protocol_whitelist', 'file', ...loop, '-i', path]
}

function replacementVideoFilter(
  replacement: EditorReplacement,
  snapshot: EditorSnapshot,
  fit: string,
): string {
  const fps = snapshot.source.fps
  const start = replacement.sourceIn === undefined ? 0 : replacement.sourceIn / fps
  const windowSeconds = secondsOf(replacement.toFrame - replacement.fromFrame, fps)
  const pad = replacement.endMode === 'hold' ? `,tpad=stop_mode=clone:stop_duration=${windowSeconds}` : ''
  return (
    `trim=start=${start.toFixed(6)}:duration=${windowSeconds},setpts=PTS-STARTPTS,` +
    `${fit}${pad},trim=duration=${windowSeconds},setpts=PTS-STARTPTS`
  )
}

function replacementFilter(replacement: EditorReplacement, index: number, snapshot: EditorSnapshot): string {
  const fit = fitFilter(snapshot)
  const input = `[${index + 1}:v]`
  if (replacement.asset.kind === 'video') {
    return `${input}${replacementVideoFilter(replacement, snapshot, fit)}[r${index}]`
  }
  const windowSeconds = secondsOf(replacement.toFrame - replacement.fromFrame, snapshot.source.fps)
  return `${input}${fit},trim=duration=${windowSeconds},setpts=PTS-STARTPTS[r${index}]`
}

function mappedWindow(
  replacement: EditorReplacement,
  timeline: OutputTimeline,
  fps: number,
): { start: string; end: string } {
  const [fromFrame, toFrame] =
    timeline.removedFrames === 0
      ? [replacement.fromFrame, replacement.toFrame]
      : [timeline.mapFrame(replacement.fromFrame), timeline.mapFrame(replacement.toFrame)]
  return { start: secondsOf(fromFrame, fps), end: secondsOf(toFrame, fps) }
}

function overlayFilter(
  replacement: EditorReplacement,
  index: number,
  snapshot: EditorSnapshot,
  previous: string,
  timeline: OutputTimeline,
): string {
  const window = mappedWindow(replacement, timeline, snapshot.source.fps)
  const current = `[r${index}]`
  return `[${previous}]${current}overlay=0:0:enable='gte(t,${window.start})*lt(t,${window.end})'[v${index}]`
}

function trimmedBaseFilter(snapshot: EditorSnapshot, timeline: OutputTimeline, filters: string[]): void {
  const fit = fitFilter(snapshot)
  const labels = timeline.keepSegments.map((segment, index) => {
    filters.push(
      `[0:v]trim=start_frame=${segment.fromFrame}:end_frame=${segment.toFrame},` +
        `setpts=PTS-STARTPTS,${fit}[s${index}]`,
    )
    return `[s${index}]`
  })
  if (labels.length === 0) throw new Error('停顿剪辑点不能移除全部画面')
  if (labels.length === 1) {
    filters.push(`${labels[0]}null[base]`)
  } else {
    filters.push(`${labels.join('')}concat=n=${labels.length}:v=1:a=0[base]`)
  }
}

function videoFilterChain(snapshot: EditorSnapshot, timeline: OutputTimeline, filters: string[]): string {
  if (timeline.removedFrames === 0) {
    const duration = secondsOf(snapshot.source.frameCount, snapshot.source.fps)
    filters.push(`[0:v]${fitFilter(snapshot)},trim=duration=${duration},setpts=PTS-STARTPTS[base]`)
  } else {
    trimmedBaseFilter(snapshot, timeline, filters)
  }
  let current = 'base'
  for (const [index, replacement] of snapshot.replacements.entries()) {
    filters.push(replacementFilter(replacement, index, snapshot))
    filters.push(overlayFilter(replacement, index, snapshot, current, timeline))
    current = `v${index}`
  }
  return current
}

function trimmedAudioLabels(timeline: OutputTimeline, fps: number, filters: string[]): string[] {
  return timeline.keepSegments.map((segment, index) => {
    const start = secondsOf(segment.fromFrame, fps)
    const end = secondsOf(segment.toFrame, fps)
    filters.push(
      `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
        `atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[as${index}]`,
    )
    return `[as${index}]`
  })
}

function audioFilter(
  snapshot: EditorSnapshot,
  hasAudio: boolean,
  timeline: OutputTimeline,
  filters: string[],
): string {
  const outputDuration = secondsOf(timeline.outputFrameCount, snapshot.source.fps)
  if (!hasAudio) {
    return `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${outputDuration},asetpts=PTS-STARTPTS[aout]`
  }
  if (timeline.removedFrames === 0) {
    return `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=${outputDuration},asetpts=PTS-STARTPTS[aout]`
  }
  const labels = trimmedAudioLabels(timeline, snapshot.source.fps, filters)
  return `${labels.join('')}concat=n=${labels.length}:v=0:a=1,atrim=duration=${outputDuration},asetpts=PTS-STARTPTS[aout]`
}

function replacementInputs(input: RenderPlanInput): string[] {
  const args: string[] = []
  const fps = input.snapshot.source.fps
  const duration = secondsOf(input.snapshot.source.frameCount, fps)
  for (const [index, replacement] of input.snapshot.replacements.entries()) {
    const path = input.replacementPaths[index]
    if (!path) throw new Error('替换素材路径缺失')
    args.push(...inputArgsOf(replacement.asset.kind, path, fps, duration))
  }
  return args
}

export function buildRenderArgs(input: RenderPlanInput): string[] {
  const { snapshot, sourcePath, outputPath } = input
  const fps = snapshot.source.fps
  const sourceDuration = secondsOf(snapshot.source.frameCount, fps)
  const timeline = outputTimelineOf(snapshot)
  const outputDuration = secondsOf(timeline.outputFrameCount, fps)
  const filters: string[] = []
  let videoOut = videoFilterChain(snapshot, timeline, filters)
  // 合成后再缩放，保证替换镜头和底片使用同一工程画幅。
  if (input.output) {
    const { width, height } = input.output
    filters.push(
      `[${videoOut}]scale=${width}:${height}:flags=lanczos:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[delivery]`,
    )
    videoOut = 'delivery'
  }
  // A verified mix already contains the entire picture and AAC track. Let both streams reach EOF.
  const copy = input.bookMix && timeline.removedFrames === 0
  if (!copy) filters.push(audioFilter(snapshot, input.hasAudio, timeline, filters))
  return [
    '-y',
    '-v',
    'error',
    ...(input.bookMix
      ? ['-protocol_whitelist', 'file', '-i', sourcePath]
      : inputArgsOf('video', sourcePath, fps, sourceDuration)),
    ...replacementInputs(input),
    '-filter_complex',
    filters.join(';'),
    '-map',
    `[${videoOut}]`,
    '-map',
    ...(copy ? ['0:a:0'] : ['[aout]', '-frames:v', String(timeline.outputFrameCount), '-t', outputDuration]),
    '-r',
    String(fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    ...(input.output ? ['-crf', '18'] : []),
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '1',
    '-c:a',
    ...(copy ? ['copy'] : ['aac', '-b:a', '128k', '-ar', '48000', '-ac', '2']),
    '-movflags',
    '+faststart',
    outputPath,
  ]
}
