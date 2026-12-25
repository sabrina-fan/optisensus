import type { EditorReplacement, EditorSnapshot } from '../editor/types.ts'

export type RenderPlanInput = {
  snapshot: EditorSnapshot
  sourcePath: string
  replacementPaths: readonly string[]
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

function overlayFilter(
  replacement: EditorReplacement,
  index: number,
  snapshot: EditorSnapshot,
  previous: string,
): string {
  const fps = snapshot.source.fps
  const start = secondsOf(replacement.fromFrame, fps)
  const end = secondsOf(replacement.toFrame, fps)
  const current = `[r${index}]`
  return `[${previous}]${current}overlay=0:0:enable='gte(t,${start})*lt(t,${end})'` + `[v${index}]`
}

function videoFilterChain(snapshot: EditorSnapshot, filters: string[]): string {
  const duration = secondsOf(snapshot.source.frameCount, snapshot.source.fps)
  filters.push(`[0:v]${fitFilter(snapshot)},trim=duration=${duration},setpts=PTS-STARTPTS[base]`)
  let current = 'base'
  for (const [index, replacement] of snapshot.replacements.entries()) {
    filters.push(replacementFilter(replacement, index, snapshot))
    filters.push(overlayFilter(replacement, index, snapshot, current))
    current = `v${index}`
  }
  return current
}

function audioFilter(snapshot: EditorSnapshot, hasAudio: boolean): string {
  const duration = secondsOf(snapshot.source.frameCount, snapshot.source.fps)
  if (!hasAudio) {
    return `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${duration},asetpts=PTS-STARTPTS[aout]`
  }
  return `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=${duration},asetpts=PTS-STARTPTS[aout]`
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
  const duration = secondsOf(snapshot.source.frameCount, fps)
  const filters: string[] = []
  const videoOut = videoFilterChain(snapshot, filters)
  filters.push(audioFilter(snapshot, input.hasAudio))
  return [
    '-y',
    '-v',
    'error',
    ...inputArgsOf('video', sourcePath, fps, duration),
    ...replacementInputs(input),
    '-filter_complex',
    filters.join(';'),
    '-map',
    `[${videoOut}]`,
    '-map',
    '[aout]',
    '-frames:v',
    String(snapshot.source.frameCount),
    '-t',
    duration,
    '-r',
    String(fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '1',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    outputPath,
  ]
}
