import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FFMPEG = process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg'
const FFPROBE = process.env.OPTISENSUS_RENDER_FFPROBE ?? 'ffprobe'

const clipCache = new Map<string, Buffer>()

function tmpDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function withTempFile<T>(bytes: Buffer, operation: (path: string) => T): T {
  const dir = tmpDir('optisensus-jm014-media-')
  try {
    const path = join(dir, 'clip.mp4')
    writeFileSync(path, bytes)
    return operation(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function syntheticClipArgs(
  options: {
    color: 'red' | 'blue' | 'green'
    seconds: number
    audioHz?: number
    width?: number
    height?: number
  },
  output: string,
): string[] {
  const seconds = String(options.seconds)
  const width = options.width ?? 720
  const height = options.height ?? 1280
  const color = `color=c=${options.color}:s=${width}x${height}:r=24:d=${seconds}`
  const sine = `sine=frequency=${options.audioHz ?? 440}:sample_rate=44100:duration=${seconds}`
  return [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    color,
    '-f',
    'lavfi',
    '-i',
    sine,
    '-map',
    '0:v',
    '-map',
    '1:a',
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
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-ar',
    '44100',
    '-ac',
    '1',
    '-t',
    seconds,
    '-movflags',
    '+faststart',
    output,
  ]
}

function renderSyntheticClip(
  options: {
    color: 'red' | 'blue' | 'green'
    seconds: number
    audioHz?: number
    width?: number
    height?: number
  },
  output: string,
): void {
  execFileSync(FFMPEG, syntheticClipArgs(options, output), { timeout: 30_000 })
}

export function syntheticClip(options: {
  color: 'red' | 'blue' | 'green'
  seconds: number
  audioHz?: number
  width?: number
  height?: number
}): Buffer {
  const key = [
    options.color,
    options.seconds,
    options.audioHz ?? 440,
    options.width ?? 720,
    options.height ?? 1280,
  ].join(':')
  const cached = clipCache.get(key)
  if (cached) return cached
  const dir = tmpDir('optisensus-jm014-clip-')
  const output = join(dir, 'clip.mp4')
  try {
    renderSyntheticClip(options, output)
    const bytes = readFileSync(output)
    clipCache.set(key, bytes)
    return bytes
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export type ClipProbe = {
  videoDurationSeconds: number | null
  videoStartSeconds: number | null
  audioStartSeconds: number | null
  durationSeconds: number
  byteSize: number
  videoCodec: string | null
  width: number | null
  height: number | null
  fps: number | null
  frameCount: number | null
  pixelFormat: string | null
  audioCodec: string | null
  audioSampleRate: number | null
  audioChannels: number | null
  audioDurationSeconds: number | null
}

type ProbeRecord = Record<string, unknown>

function recordOf(value: unknown): ProbeRecord {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value))
  return value as ProbeRecord
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseRate(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0) return null
  const [numerator, denominator] = value.split('/')
  const top = Number(numerator)
  const bottom = denominator === undefined ? 1 : Number(denominator)
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom === 0) return null
  return top / bottom
}

type VideoProbeFields = Pick<
  ClipProbe,
  'videoCodec' | 'width' | 'height' | 'fps' | 'frameCount' | 'pixelFormat'
>

type AudioProbeFields = Pick<
  ClipProbe,
  'audioCodec' | 'audioSampleRate' | 'audioChannels' | 'audioDurationSeconds'
>

function videoProbeFields(video: ProbeRecord | undefined): VideoProbeFields {
  if (!video) {
    return { videoCodec: null, width: null, height: null, fps: null, frameCount: null, pixelFormat: null }
  }
  return {
    videoCodec: textOf(video.codec_name),
    width: numberOf(video.width),
    height: numberOf(video.height),
    fps: parseRate(video.avg_frame_rate ?? video.r_frame_rate),
    frameCount: numberOf(video.nb_read_frames ?? video.nb_frames),
    pixelFormat: textOf(video.pix_fmt),
  }
}

function audioProbeFields(audio: ProbeRecord | undefined): AudioProbeFields {
  if (!audio) {
    return { audioCodec: null, audioSampleRate: null, audioChannels: null, audioDurationSeconds: null }
  }
  return {
    audioCodec: textOf(audio.codec_name),
    audioSampleRate: numberOf(audio.sample_rate),
    audioChannels: numberOf(audio.channels),
    audioDurationSeconds: numberOf(audio.duration),
  }
}

function parseClipProbe(raw: string): ClipProbe {
  const parsed = recordOf(JSON.parse(raw))
  const format = recordOf(parsed.format)
  const streams = (Array.isArray(parsed.streams) ? parsed.streams : []).map(recordOf)
  const video = streams.find((stream) => stream.codec_type === 'video')
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  return {
    videoDurationSeconds: numberOf(video?.duration),
    videoStartSeconds: numberOf(video?.start_time),
    audioStartSeconds: numberOf(audio?.start_time),
    durationSeconds: numberOf(format.duration) ?? 0,
    byteSize: numberOf(format.size) ?? 0,
    ...videoProbeFields(video),
    ...audioProbeFields(audio),
  }
}

export function probeClip(bytes: Buffer): ClipProbe {
  return withTempFile(bytes, (path) => {
    const raw = execFileSync(
      FFPROBE,
      ['-v', 'error', '-count_frames', '-print_format', 'json', '-show_format', '-show_streams', path],
      { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    )
    return parseClipProbe(raw)
  })
}

export type Rgb = [number, number, number]

function frameColor(bytes: Buffer, atSeconds: number): Rgb {
  return withTempFile(bytes, (path) => {
    const stdout = execFileSync(
      FFMPEG,
      [
        '-v',
        'error',
        '-ss',
        String(atSeconds),
        '-i',
        path,
        '-frames:v',
        '1',
        '-vf',
        'scale=1:1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1',
      ],
      { timeout: 30_000, maxBuffer: 1024 },
    )
    assert.equal(stdout.length, 3, '采样帧应输出 RGB 三通道')
    return [stdout[0]!, stdout[1]!, stdout[2]!]
  })
}

function assertFrameColor(bytes: Buffer, atSeconds: number, expected: Rgb): void {
  const [red, green, blue] = frameColor(bytes, atSeconds)
  const [wantRed, wantGreen, wantBlue] = expected
  assert.ok(
    Math.abs(red - wantRed) <= 40 && Math.abs(green - wantGreen) <= 40 && Math.abs(blue - wantBlue) <= 40,
    `${atSeconds}s 帧颜色不符：实际 (${red},${green},${blue})，期望 (${wantRed},${wantGreen},${wantBlue})`,
  )
}

export const COLOR_RGB = {
  red: [254, 0, 0] as Rgb,
  blue: [0, 0, 255] as Rgb,
  green: [1, 128, 1] as Rgb,
}

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function assertComposedClip(
  bytes: Buffer,
  expected: {
    durationSeconds: number
    colors: Array<{ atSeconds: number; color: keyof typeof COLOR_RGB }>
    width?: number
    height?: number
  },
): ClipProbe {
  const probe = probeClip(bytes)
  const expectedFrames = Math.round(expected.durationSeconds * 24)
  assert.ok(
    Math.abs(probe.durationSeconds - expected.durationSeconds) <= 0.15,
    `成片总时长应约为 ${expected.durationSeconds}s，实际 ${probe.durationSeconds}s`,
  )
  assert.ok(
    Math.abs((probe.audioDurationSeconds ?? 0) - expected.durationSeconds) <= 0.2,
    `成片音轨时长应约为 ${expected.durationSeconds}s，实际 ${probe.audioDurationSeconds}s`,
  )
  assert.equal(probe.width, expected.width ?? 720)
  assert.equal(probe.height, expected.height ?? 1280)
  assert.ok(probe.fps !== null && Math.abs(probe.fps - 24) < 0.01, `帧率应为 24，实际 ${probe.fps}`)
  assert.ok(
    probe.frameCount !== null && Math.abs(probe.frameCount - expectedFrames) <= 2,
    `帧数应约为 ${expectedFrames}，实际 ${probe.frameCount}`,
  )
  assert.equal(probe.videoCodec, 'h264')
  assert.equal(probe.pixelFormat, 'yuv420p')
  assert.equal(probe.audioCodec, 'aac')
  assert.equal(probe.audioSampleRate, 44100)
  assert.equal(probe.audioChannels, 1)
  for (const sample of expected.colors) {
    assertFrameColor(bytes, sample.atSeconds, COLOR_RGB[sample.color])
  }
  return probe
}
