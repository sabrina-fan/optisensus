import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { runCommand } from './frame-studio-command.mts'

const FFMPEG_BIN = process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg'
const DEFAULT_COLORS = [
  '#ff0000',
  '#00ff00',
  '#0000ff',
  '#ffff00',
  '#ff00ff',
  '#00ffff',
  '#ff8000',
  '#8000ff',
  '#00ff80',
  '#ffffff',
  '#808080',
  '#000000',
] as const

export type SyntheticClip = {
  readonly path: string
  readonly sha256: string
  readonly byteSize: number
  readonly cleanup: () => Promise<void>
}

export type SyntheticClipInput = {
  readonly dir?: string
  readonly width?: number
  readonly height?: number
  readonly frameCount?: number
  readonly fps?: number
  readonly colors?: readonly string[]
  readonly fileName?: string
  readonly rotation?: 0 | 90 | 180 | 270
  readonly startOffsetSeconds?: number
}

async function drawSolidFrames(
  dir: string,
  width: number,
  height: number,
  frameCount: number,
  colors: readonly string[],
): Promise<void> {
  for (let index = 0; index < frameCount; index += 1) {
    const canvas = createCanvas(width, height)
    const context = canvas.getContext('2d')
    context.fillStyle = colors[index % colors.length]!
    context.fillRect(0, 0, width, height)
    await writeFile(join(dir, `frame_${String(index).padStart(3, '0')}.png`), canvas.toBuffer('image/png'))
  }
}

function encodeArgs(dir: string, fps: number, filters: string[], outputPath: string): string[] {
  return [
    '-v',
    'error',
    '-y',
    '-framerate',
    String(fps),
    '-i',
    join(dir, 'frame_%03d.png'),
    ...(filters.length === 0 ? [] : ['-vf', filters.join(',')]),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-video_track_timescale',
    String(300_000),
    '-g',
    '1',
    '-bf',
    '0',
    '-movflags',
    '+faststart',
    outputPath,
  ]
}

async function encodeClipFile(
  dir: string,
  fps: number,
  startOffsetSeconds: number | undefined,
  encodedPath: string,
): Promise<void> {
  const filters =
    startOffsetSeconds !== undefined && startOffsetSeconds > 0 ? [`setpts=PTS+${startOffsetSeconds}/TB`] : []
  const result = await runCommand({
    command: FFMPEG_BIN,
    args: encodeArgs(dir, fps, filters, encodedPath),
  })
  if (result.code !== 0) throw new Error(`合成视频生成失败: ${result.stderr.slice(0, 200)}`)
}

async function remuxRotation(encodedPath: string, outputPath: string, rotation: number): Promise<void> {
  const rotate = await runCommand({
    command: FFMPEG_BIN,
    args: [
      '-v',
      'error',
      '-y',
      '-display_rotation:v:0',
      String(rotation),
      '-i',
      encodedPath,
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      outputPath,
    ],
  })
  await rm(encodedPath, { force: true })
  if (rotate.code !== 0) throw new Error(`合成视频旋转标记失败: ${rotate.stderr.slice(0, 200)}`)
}

function clipDefaults(input: SyntheticClipInput) {
  return {
    width: input.width ?? 1920,
    height: input.height ?? 1080,
    frameCount: input.frameCount ?? 12,
    fps: input.fps ?? 24,
    colors: input.colors ?? DEFAULT_COLORS,
  }
}

export async function generateSyntheticClip(input: SyntheticClipInput = {}): Promise<SyntheticClip> {
  const defaults = clipDefaults(input)
  const dir = input.dir ?? (await mkdtemp(join(tmpdir(), 'frame-studio-clip-')))
  await mkdir(dir, { recursive: true })
  await drawSolidFrames(dir, defaults.width, defaults.height, defaults.frameCount, defaults.colors)
  const outputPath = join(dir, input.fileName ?? 'synthetic-clip.mp4')
  const rotation = input.rotation ?? 0
  const encodedPath = rotation === 0 ? outputPath : `${outputPath}.base.mp4`
  await encodeClipFile(dir, defaults.fps, input.startOffsetSeconds, encodedPath)
  if (rotation !== 0) await remuxRotation(encodedPath, outputPath, rotation)
  const bytes = await readFile(outputPath)
  return {
    path: outputPath,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true })
    },
  }
}
