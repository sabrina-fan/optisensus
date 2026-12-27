import { compositionFormat, JM_COMPOSITION_FORMAT } from './composition-policy.ts'
import type { CompositionClipProbe } from './composition-validation.ts'

type MediaSource = { path: string; clip: CompositionClipProbe }

function audioFilter(clip: CompositionClipProbe): string {
  const { audioSampleRate, fps } = JM_COMPOSITION_FORMAT
  const frames = Math.round(clip.durationSeconds * fps)
  const samples = Math.round((frames * audioSampleRate) / fps)
  const offset = Math.round(
    ((clip.audioStartSeconds ?? clip.videoStartSeconds) - clip.videoStartSeconds) * audioSampleRate,
  )
  const align = offset > 0 ? `adelay=${Math.min(offset, samples)}S` : `atrim=start_sample=${-offset}`
  return [
    `aresample=${audioSampleRate}`,
    'aformat=sample_fmts=fltp:channel_layouts=mono',
    align,
    `apad=whole_len=${samples}`,
    `atrim=end_sample=${samples}`,
    'asetpts=N/SR/TB',
  ].join(',')
}

function filterGraphOf(sources: readonly MediaSource[]): string {
  const { width, height, fps } = compositionFormat(sources[0]!.clip.width)
  const parts: string[] = []
  for (const [index, { clip }] of sources.entries()) {
    parts.push(
      `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[v${index}]`,
    )
    parts.push(`[${index}:a]${audioFilter(clip)}[a${index}]`)
  }
  const videos = sources.map((_, index) => `[v${index}]`).join('')
  const audios = sources.map((_, index) => `[a${index}]`).join('')
  parts.push(`${videos}concat=n=${sources.length}:v=1:a=0[v]`)
  parts.push(`${audios}concat=n=${sources.length}:v=0:a=1[a]`)
  return parts.join(';')
}

export function concatArgs(sources: readonly MediaSource[], outputPath: string): string[] {
  const args: string[] = ['-v', 'error', '-nostdin', '-y']
  for (const source of sources) args.push('-i', source.path)
  args.push(
    '-filter_complex',
    filterGraphOf(sources),
    '-map',
    '[v]',
    '-map',
    '[a]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(JM_COMPOSITION_FORMAT.fps),
    '-c:a',
    'aac',
    // 避免 AAC 默认双循环编码器在高码率单声道的静音转有声处停滞。
    '-aac_coder',
    'fast',
    '-b:a',
    '192k',
    '-ar',
    '44100',
    '-ac',
    '1',
    '-movflags',
    '+faststart',
    outputPath,
  )
  return args
}
