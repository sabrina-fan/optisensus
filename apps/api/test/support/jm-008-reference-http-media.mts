import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 保留人物视频多分片覆盖，避免默认 8 字节分片使 uploadedParts 回执超限。
export const REFERENCE_PART_SIZE_BYTES = 64 * 1024

export type SyntheticVideoInput = {
  width: number
  height: number
  seconds: number
  color: string
  audioHz?: number
}

export type VideoProbe = {
  width: number
  height: number
  duration: number
  audio: string | null
  video: string
}

type ProbeStream = {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
}

type ProbePayload = {
  streams?: ProbeStream[]
  format?: { duration?: string }
}

const VIDEO_CACHE = new Map<string, Buffer>()

function videoCacheKey(input: SyntheticVideoInput): string {
  return [input.width, input.height, input.seconds, input.color, input.audioHz ?? 'none'].join(':')
}

function videoSourceArgs(input: SyntheticVideoInput): string[] {
  return [
    '-f',
    'lavfi',
    '-i',
    `color=c=${input.color}:s=${input.width}x${input.height}:r=24:d=${input.seconds}`,
  ]
}

function videoAudioArgs(input: SyntheticVideoInput): string[] {
  if (input.audioHz === undefined) return ['-an']
  return [
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${input.audioHz}:sample_rate=44100:duration=${input.seconds}`,
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-ar',
    '44100',
    '-ac',
    '1',
  ]
}

function videoEncodeArgs(input: SyntheticVideoInput, output: string): string[] {
  return [
    ...videoSourceArgs(input),
    ...videoAudioArgs(input),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'stillimage',
    '-pix_fmt',
    'yuv420p',
    '-r',
    '24',
    '-t',
    String(input.seconds),
    '-movflags',
    '+faststart',
    output,
  ]
}

export function syntheticVideo(input: SyntheticVideoInput): Buffer {
  const key = videoCacheKey(input)
  const cached = VIDEO_CACHE.get(key)
  if (cached !== undefined) return cached
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-jm-008-video-'))
  try {
    const output = join(dir, 'out.mp4')
    execFileSync(
      process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
      ['-y', '-v', 'error', ...videoEncodeArgs(input, output)],
      { timeout: 60_000 },
    )
    const bytes = readFileSync(output)
    VIDEO_CACHE.set(key, bytes)
    return bytes
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function probeRaw(bytes: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-jm-008-probe-'))
  try {
    const input = join(dir, 'input.bin')
    writeFileSync(input, bytes)
    return execFileSync(
      process.env.OPTISENSUS_RENDER_FFPROBE ?? 'ffprobe',
      ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', input],
      { timeout: 30_000, encoding: 'utf8' },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function probeStream(streams: ProbeStream[], kind: string): ProbeStream | undefined {
  return streams.find((stream) => stream.codec_type === kind)
}

function probeDuration(format: ProbePayload['format']): number {
  return Number.parseFloat(format?.duration ?? '0')
}

function probeVideoSize(stream: ProbeStream | undefined): { width: number; height: number } {
  return { width: stream?.width ?? 0, height: stream?.height ?? 0 }
}

function parseVideoProbe(raw: string): VideoProbe {
  const parsed = JSON.parse(raw) as ProbePayload
  const streams = parsed.streams ?? []
  const video = probeStream(streams, 'video')
  const audio = probeStream(streams, 'audio')
  return {
    ...probeVideoSize(video),
    duration: probeDuration(parsed.format),
    audio: audio?.codec_name ?? null,
    video: video?.codec_name ?? '',
  }
}

export function probeVideo(bytes: Buffer): VideoProbe {
  return parseVideoProbe(probeRaw(bytes))
}
