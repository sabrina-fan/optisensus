import { outputTimelineOf, type OutputTimeline } from '../editor/pause-timeline.ts'
import { isMainLayer, layersOf } from '../editor/layers.ts'
import type { EditorLayer, EditorReplacement, EditorSnapshot } from '../editor/types.ts'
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

type LayerRect = { x: number; y: number; width: number; height: number }

function secondsOf(frames: number, fps: number): string {
  return (frames / fps).toFixed(6)
}

function containFilter(snapshot: EditorSnapshot): string {
  const { width, height, fps } = snapshot.source
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps},setsar=1`
  )
}

function layerOf(layers: EditorLayer[], replacement: EditorReplacement): EditorLayer {
  const layer = layers.find(
    (entry) => entry.nodeId === replacement.nodeId && entry.instance === replacement.instance,
  )
  if (!layer) throw new Error('替换元素不在受控图层目录中')
  return layer
}

function layerRectOf(layer: EditorLayer, snapshot: EditorSnapshot): LayerRect {
  const { width, height } = snapshot.source
  const x = Math.round((width * layer.layout.x) / 100)
  const y = Math.round((height * layer.layout.y) / 100)
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, Math.round((width * layer.layout.width) / 100))),
    height: Math.max(1, Math.min(height - y, Math.round((height * layer.layout.height) / 100))),
  }
}

function coverFilter(rect: LayerRect, fps: number, x: number, y: number): string {
  const focusX = (x / 100).toFixed(4)
  const focusY = (y / 100).toFixed(4)
  return (
    `scale=${rect.width}:${rect.height}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${rect.width}:${rect.height}:(iw-${rect.width})*${focusX}:(ih-${rect.height})*${focusY},` +
    `fps=${fps},setsar=1`
  )
}

function inputArgsOf(
  kind: 'image' | 'video',
  path: string,
  fps: number,
  duration: string,
  loop: boolean,
): string[] {
  const mode =
    kind === 'image'
      ? ['-loop', '1', '-framerate', String(fps), '-t', duration]
      : loop
        ? ['-stream_loop', '-1']
        : []
  return ['-protocol_whitelist', 'file', ...mode, '-i', path]
}

function replacementFilter(
  replacement: EditorReplacement,
  index: number,
  snapshot: EditorSnapshot,
  rect: LayerRect,
  timeline: OutputTimeline,
): string {
  const { fps } = snapshot.source
  const { sourceIn, sourceFrames, endMode, fromFrame, toFrame } = replacement
  const contain = isMainLayer(replacement) && replacement.x === undefined && replacement.y === undefined
  const filters = [
    contain ? containFilter(snapshot) : coverFilter(rect, fps, replacement.x ?? 50, replacement.y ?? 50),
  ]
  const length = toFrame - fromFrame
  if (sourceIn !== undefined && sourceFrames !== undefined) {
    filters.push(`trim=start_frame=${sourceIn}:end_frame=${sourceFrames}`, 'setpts=PTS-STARTPTS')
    const span = sourceFrames - sourceIn
    if (endMode === 'hold') filters.push(`tpad=stop_mode=clone:stop=${length}`)
    else if (span < length) filters.push(`loop=loop=-1:size=${span}:start=0`)
  }
  filters.push(`trim=end_frame=${length}`, `setpts=N+${timeline.mapFrame(fromFrame)}`)
  return `[${index + 1}:v]${filters.join(',')}[r${index}]`
}

function overlayFilter(
  replacement: EditorReplacement,
  index: number,
  previous: string,
  timeline: OutputTimeline,
  rect: LayerRect,
): string {
  // 在定帧率时间线上直接比较帧号，避免小数秒舍入推迟半开区间边界。
  const start = timeline.mapFrame(replacement.fromFrame)
  const end = timeline.mapFrame(replacement.toFrame)
  const current = `[r${index}]`
  return `[${previous}]${current}overlay=${rect.x}:${rect.y}:enable='gte(n,${start})*lt(n,${end})'[v${index}]`
}

function trimmedBaseFilter(snapshot: EditorSnapshot, timeline: OutputTimeline, filters: string[]): void {
  const fit = containFilter(snapshot)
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
    filters.push(`[0:v]${containFilter(snapshot)},trim=duration=${duration},setpts=PTS-STARTPTS[base]`)
  } else {
    trimmedBaseFilter(snapshot, timeline, filters)
  }
  const layers = layersOf(snapshot)
  let current = 'base'
  for (const [index, replacement] of snapshot.replacements.entries()) {
    const rect = layerRectOf(layerOf(layers, replacement), snapshot)
    filters.push(replacementFilter(replacement, index, snapshot, rect, timeline))
    filters.push(overlayFilter(replacement, index, current, timeline, rect))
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
  for (const [index, replacement] of input.snapshot.replacements.entries()) {
    const path = input.replacementPaths[index]
    if (!path) throw new Error('替换素材路径缺失')
    const windowSeconds = secondsOf(replacement.toFrame - replacement.fromFrame, fps)
    const loop = replacement.sourceFrames === undefined
    args.push(...inputArgsOf(replacement.asset.kind, path, fps, windowSeconds, loop))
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
      : inputArgsOf('video', sourcePath, fps, sourceDuration, true)),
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
