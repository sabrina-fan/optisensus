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

function pixels(depth: boolean, order: number[], camera: boolean) {
  const width = 480,
    height = 270
  const bytes = Buffer.alloc(width * height * order.length)
  for (const [i, t] of order.entries()) {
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
  const order = Array.from({ length: count }, (_, i) => (reversed ? 89 - i : i))
  encodeClip(dir, depth, pixels(depth, order, camera))
}

function encodeClip(dir: string, depth: boolean, bytes: Buffer) {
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

export function renderRelativeDepth(dir: string, order: number[], offset: number) {
  // Defocus the silhouette and vary the black level independently of the subject's motion.
  const filters = [
    'shuffleframes=' + order.join(' '),
    'pad=iw+' + offset + ':ih:' + offset + ':0:color=black,crop=480:270:0:0',
    'gblur=sigma=3',
    "geq=lum='55+25*sin(N*0.83)+28*X/W+0.58*lum(X,Y)':cb=128:cr=128",
  ]
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      'planes.mp4',
      '-vf',
      filters.join(','),
      '-c:v',
      'libx265',
      '-x265-params',
      'pools=none:frame-threads=1:log-level=error',
      'depth.mp4',
    ],
    { cwd: dir, timeout: 15000 },
  )
}

// The lower plane has a continuous depth ramp. Its threshold contour
// moves with exposure, even though the textured ground is stationary.
export function suspendedClip(dir: string, depth: boolean, floor: boolean, order: number[]) {
  const bytes = pixels(depth, order, false)
  for (const [i, frame] of order.entries()) {
    const left = 20 + 2 * frame
    const image = bytes.subarray(480 * 270 * i, 480 * 270 * (i + 1))
    // Narrow suspension strap has a changing depth silhouette, but
    // the underlying box and its texture translate uniformly.
    for (let y = 0; y < 30; y++) {
      const start = y * 480 + left + 4
      const width = depth && i % 2 ? 13 : 5
      image.fill(depth ? 225 : 190, start, start + width)
    }
    if (depth && floor) {
      for (let y = 150; y < 270; y++) {
        image.fill(16 + Math.floor(1.8 * (y - 150)) + (i % 3), y * 480, (y + 1) * 480)
      }
    }
  }
  encodeClip(dir, depth, bytes)
}

// A pair of long, narrow cables spans more rows than the textured payload.
// The depth estimator loses one cable for a frame, without losing the payload.
export function riggingClip(dir: string, depth: boolean, order: number[]) {
  const frames = pixels(depth, order, false)
  for (const [index, frame] of order.entries()) {
    const image = frames.subarray(index * 480 * 270, (index + 1) * 480 * 270)
    image.copyWithin(100 * 480, 0, 170 * 480)
    image.fill(depth ? 15 : 24, 0, 100 * 480)
    for (let y = 0; y < 130; y++) {
      const start = y * 480 + 20 + 2 * frame
      if (!depth || frame !== 11) image.fill(depth ? 225 : 190, start + 6, start + 8)
      image.fill(depth ? 225 : 190, start + 82, start + 84)
    }
  }
  encodeClip(dir, depth, frames)
}
