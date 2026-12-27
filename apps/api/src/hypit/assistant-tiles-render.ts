import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseImageInfo } from '../frame-image-info.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import { createSandboxScratch, cleanupSandboxScratch } from '../render/scratch.ts'
import { invalid, type Clock, type Hit, type Page } from './assistant-tiles-model.ts'

function dimensions(bytes: Buffer) {
  const parsed = parseImageInfo(bytes)
  if (!parsed.ok || parsed.info.format !== 'jpeg' || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
    invalid('TILE_JPEG_INVALID')
  return parsed.info
}

function sizeOf({ spec, frames }: Page) {
  const first = dimensions(frames[0]!.jpeg)
  for (const frame of frames) {
    const info = dimensions(frame.jpeg)
    if (info.width !== first.width || info.height !== first.height) invalid('TILE_JPEG_INVALID')
  }
  const picture = Math.max(1, Math.round((first.height * spec.cell) / first.width))
  const font = Math.max(11, Math.min(28, Math.floor(spec.cell / 14)))
  const band = spec.labelTime ? font * 3 : 0
  const rows = Math.ceil(frames.length / spec.columns)
  const width = spec.columns * spec.cell
  const height = rows * (picture + band)
  if (width > 8192 || height > 8192 || width * height > 16_000_000) invalid('TILE_PAGE_LIMIT')
  return { width, height, picture, font, band, rows }
}

function labelOf(clock: Clock, hit: Hit) {
  const n = BigInt(hit.pts - clock.firstPts) * BigInt(clock.timeBaseNumerator) * 1000n
  const d = BigInt(clock.timeBaseDenominator)
  const ms = (2n * n + d) / (2n * d)
  const hours = String(ms / 3600000n).padStart(2, '0')
  const minutes = String((ms / 60000n) % 60n).padStart(2, '0')
  const seconds = String((ms / 1000n) % 60n).padStart(2, '0')
  const fraction = String(ms % 1000n).padStart(3, '0')
  return hours + ':' + minutes + ':' + seconds + '.' + fraction
}

async function stage(page: Page, inputDir: string) {
  for (const [index, frame] of page.frames.entries()) {
    await writeFile(join(inputDir, index + '.jpg'), frame.jpeg, { flag: 'wx' })
    if (!page.spec.labelTime) continue
    const time = labelOf(page.clock, frame)
    await writeFile(join(inputDir, index + '.txt'), time, { flag: 'wx' })
  }
}

function filterOf({ spec, frames, clock }: Page, size: ReturnType<typeof sizeOf>) {
  const { picture, font, band, rows } = size
  const steps = ['scale=' + spec.cell + ':' + picture + ':flags=lanczos', 'format=yuv444p', 'setsar=1']
  if (band) {
    steps.push('pad=iw:' + (picture + band) + ':0:0:color=0x141D29')
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i]!
      const number = '#' + frame.frameNumber
      const length = Math.max(number.length, labelOf(clock, frame).length)
      const textSize = Math.min(font, Math.floor(((spec.cell - 8) * 1.4) / length))
      if (textSize < 8) invalid('TILE_PAGE_LIMIT')
      const style = ':expansion=none:fontsize=' + textSize + ":x=(w-text_w)/2:enable='eq(n," + i + ")'"
      steps.push(
        'drawtext=textfile=/work/input/' +
          i +
          '.txt:fontcolor=white:y=' +
          (picture + Math.round(band / 4)) +
          '-text_h/2' +
          style,
      )
      steps.push(
        "drawtext=text='" +
          number +
          "':fontcolor=0x8CD5FF:y=" +
          (picture + Math.round((3 * band) / 4)) +
          '-text_h/2' +
          style,
      )
    }
  }
  steps.push('tile=' + spec.columns + 'x' + rows + ':color=0x141D29')
  return steps.join(',')
}

function encodeArgs(page: Page, size: ReturnType<typeof sizeOf>, inputDir: string) {
  return [
    '-nostdin',
    '-v',
    'error',
    '-xerror',
    '-threads',
    '1',
    '-filter_threads',
    '1',
    '-protocol_whitelist',
    'file',
    '-f',
    'image2',
    '-c:v',
    'mjpeg',
    '-err_detect',
    'explode',
    '-noautorotate',
    '-start_number',
    '0',
    '-i',
    join(inputDir, '%d.jpg'),
    '-vf',
    filterOf(page, size),
    '-frames:v',
    '1',
    '-c:v',
    'mjpeg',
    '-q:v',
    '2',
    '-pix_fmt',
    'yuvj444p',
    '-f',
    'image2pipe',
    '-',
  ]
}

export async function composePage(page: Page) {
  const size = sizeOf(page)
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    if (job.config.driver !== 'docker') invalid('TILE_SANDBOX_REQUIRED')
    await stage(page, scratch.inputDir)
    const { stdout: bytes } = await job.runCommand({
      toolRole: 'ffmpeg',
      command: 'ffmpeg',
      env: { NODE_ENV: 'production' },
      label: 'Hypit JPEG tiles',
      timeoutMs: 60000,
      maxOutputBytes: 64 * 1024 * 1024,
      args: encodeArgs(page, size, scratch.inputDir),
    })
    const { width, height } = dimensions(bytes)
    if (width !== size.width || height !== size.height) throw new Error('size')
    return { bytes, width, height }
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}
