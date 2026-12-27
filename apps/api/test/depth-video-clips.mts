import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { rename } from 'node:fs/promises'

function foreground(t: number, x: number, y: number) {
  return t < 60 && x >= 0 && x < 90 && y >= 30 && y < 140
}

function checker(x: number, y: number) {
  return ((x >> 3) ^ (y >> 3)) & 1
}

function sourcePixel(t: number, x: number, y: number, camera: boolean) {
  if (t >= 60) return 120
  return (t < 30 ? 24 : 90) + checker(x - (camera ? t : 0), y) * 20
}

function pixels(depth: boolean, reversed: boolean, count: number, camera: boolean) {
  const width = 480,
    height = 270
  const bytes = Buffer.alloc(width * height * count)
  for (let i = 0; i < count; i++) {
    const t = reversed ? 89 - i : i
    const x0 = 20 + (t % 30) * 2
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const inside = foreground(t, x - x0, y)
        const offset = (i * height + y) * width + x
        if (depth) bytes[offset] = inside ? 225 : 15
        else bytes[offset] = inside ? 165 + checker(x - x0, y) * 85 : sourcePixel(t, x, y, camera)
      }
  }
  return bytes
}

export function clip(dir: string, depth: boolean, reversed = false, count = 90, camera = false) {
  const bytes = pixels(depth, reversed, count, camera)
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-s',
      '480x270',
      '-r',
      '30',
      '-i',
      'pipe:0',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      depth ? 'libx265' : 'libx264',
      '-threads',
      '1',
      ...(depth ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error'] : []),
      depth ? 'depth.mp4' : 'source.mp4',
    ],
    { cwd: dir, input: bytes, timeout: 20000 },
  )
}

export function scale(dir: string, name: 'source' | 'depth', filter: string) {
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      name + '.mp4',
      '-vf',
      filter + ',scale=1280:720',
      '-threads',
      '1',
      '-c:v',
      name === 'depth' ? 'libx265' : 'libx264',
      ...(name === 'depth' ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error'] : []),
      'scaled.mp4',
    ],
    { cwd: dir, timeout: 20000 },
  )
  return rename(join(dir, 'scaled.mp4'), join(dir, name + '.mp4'))
}
