import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ffmpeg = process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg'
const ffprobe = process.env.OPTISENSUS_RENDER_FFPROBE ?? 'ffprobe'
const options = { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }

export type Rotation = 90 | 270

function encodeMarkedClip(raw: string): void {
  const filter = [
    'color=black:s=1280x720:r=4:d=4',
    'drawbox=0:0:240:180:red:t=fill',
    'drawbox=1040:0:240:180:lime:t=fill',
    'drawbox=0:540:240:180:blue:t=fill',
    'drawbox=1040:540:240:180:yellow:t=fill',
    "drawbox=540:260:200:200:white:t=fill:enable='eq(n,15)'",
  ].join(',')
  execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      filter,
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=660:duration=4',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-threads',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      raw,
    ],
    options,
  )
}

export function rotatedClip(angle: Rotation): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'qa-runtime-jm-'))
  try {
    const raw = join(dir, 'source.mp4')
    const out = join(dir, 'display.mp4')
    encodeMarkedClip(raw)
    execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-display_rotation:v:0',
        String(angle),
        '-i',
        raw,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        out,
      ],
      options,
    )
    const clip = readFileSync(out)
    assertLastMarker(clip)
    return clip
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 先核对片源本身，避免标记误画到前一帧也能通过。
function assertLastMarker(input: Buffer): void {
  const centers = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-noautorotate',
      '-i',
      'pipe:0',
      '-vf',
      'crop=2:2:640:360,format=gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { ...options, input },
  )
  assert.equal(centers.length, 16 * 4)
  assert.ok(centers.subarray(0, 15 * 4).every((v) => v < 55))
  assert.ok(centers.subarray(15 * 4).every((v) => v > 200))
}

export function probeClip(input: Buffer, angle: Rotation) {
  const json = execFileSync(
    ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,time_base,duration_ts:stream_side_data=rotation:frame=pts',
      '-of',
      'json',
      'pipe:0',
    ],
    { ...options, input },
  )
  const { streams, frames } = JSON.parse(json.toString()) as {
    streams: {
      width: number
      height: number
      time_base: string
      duration_ts: number
      side_data_list: { rotation: number }[]
    }[]
    frames: { pts: number }[]
  }
  const stream = streams[0]!
  const rotation = (stream.side_data_list[0]!.rotation + 360) % 360
  assert.equal(rotation, angle)
  assert.deepEqual([stream.width, stream.height], [1280, 720])
  assert.equal(frames.length, 16)
  const [num, den] = stream.time_base.split('/').map(Number)
  assert.equal(stream.duration_ts * num!, 4 * den!)
  const pts = frames.at(-1)!.pts
  assert.equal(pts * num! * 4, 15 * den!)
  return {
    probe: {
      width: stream.height,
      height: stream.width,
      codedWidth: stream.width,
      codedHeight: stream.height,
      rotation: angle,
      firstPts: frames[0]!.pts,
      durationPts: stream.duration_ts,
      timeBaseNumerator: num!,
      timeBaseDenominator: den!,
      frameRateNumerator: 4,
      frameRateDenominator: 1,
    },
    actual: { pts, timeBaseNumerator: num!, timeBaseDenominator: den! },
  }
}

// 只处理上面生成的 16 帧短片。完整解码后反序输出一帧，不按时长估算。
export function decodeTail(input: Buffer): Buffer {
  return execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-i',
      'pipe:0',
      '-vf',
      'reverse',
      '-frames:v',
      '1',
      '-c:v',
      'png',
      '-threads',
      '1',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { ...options, input },
  )
}

export function assertTailPixels(input: Buffer, angle: Rotation): void {
  assert.equal(input.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.deepEqual([input.readUInt32BE(16), input.readUInt32BE(20)], [720, 1280])
  const rgb = execFileSync(
    ffmpeg,
    ['-v', 'error', '-noautorotate', '-i', 'pipe:0', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
    { ...options, input },
  )
  assert.equal(rgb.length, 720 * 1280 * 3)
  function pixel(x: number, y: number): string {
    const start = (720 * y + x) * 3
    return Array.from(rgb.subarray(start, start + 3), (v) => (v > 200 ? '1' : v < 55 ? '0' : '?')).join('')
  }
  // FFmpeg 正角为逆时针。按显示画面左上、右上、左下、右下独立核色。
  assert.deepEqual(
    [pixel(90, 120), pixel(630, 120), pixel(90, 1160), pixel(630, 1160)],
    angle === 90 ? ['010', '110', '100', '001'] : ['001', '100', '110', '010'],
  )
  assert.equal(pixel(360, 640), '111', '仅第 16 帧中心为白色')
}
