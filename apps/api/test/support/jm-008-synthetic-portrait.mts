import { createCanvas } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'

export function illustration(centres: number[]) {
  const c = createCanvas(640, 960)
  const g = c.getContext('2d')
  g.fillStyle = '#787878'
  g.fillRect(0, 0, 640, 960)
  for (const x of centres) {
    function oval(center: [number, number], radii: [number, number], color: string, start = 0, end = 360) {
      g.beginPath()
      g.ellipse(...center, ...radii, 0, (start * Math.PI) / 180, (end * Math.PI) / 180)
      if (end === 360) {
        g.fillStyle = color
        g.fill()
      } else {
        g.strokeStyle = color
        g.lineWidth = 5
        g.stroke()
      }
    }
    g.fillStyle = '#145bab'
    g.fillRect(x - 134, 296, 268, 380)
    oval([x, 180], [87, 106], '#303030')
    oval([x, 180], [83, 102], '#cdcdcd')
    for (const eye of [x - 25, x + 25]) {
      oval([eye, 157], [18, 10], '#f5f5f5')
      oval([eye, 157], [7, 7], '#232323')
      oval([eye, 147], [20, 10], '#303030', 200, 340)
    }
    g.strokeStyle = '#727272'
    g.lineWidth = 4
    g.beginPath()
    g.moveTo(x, 167)
    g.lineTo(x - 8, 199)
    g.lineTo(x + 7, 199)
    g.stroke()
    oval([x, 218], [35, 20], '#303030', 10, 170)
  }
  return c.toBuffer('image/png')
}

export function encode(frame: Buffer, delay = false) {
  return execFileSync(
    process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
    [
      '-v',
      'error',
      '-loop',
      '1',
      '-framerate',
      '12',
      '-i',
      'pipe:0',
      '-t',
      '3',
      '-an',
      '-vf',
      delay ? "gblur=sigma=2,drawbox=color=black:t=fill:enable='lt(t,1)'" : 'gblur=sigma=2',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { input: frame, timeout: 15000 },
  )
}

let portrait: Buffer | undefined
export function singlePortrait() {
  portrait ??= encode(illustration([215]))
  return portrait
}
