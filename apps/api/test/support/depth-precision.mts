import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { prepareWork } from '../../src/depth-video-work.ts'

const dir = resolve(process.argv[2]!)
const name = process.argv[3]!
const fps = Number.parseInt(name) || 30
const [width, height] = name.includes('portrait') ? [144, 256] : [256, 144]
const count = name.includes('many') ? 130 : name.includes('tail') ? fps - 1 : fps
const bytes = Buffer.alloc(width * height * count)
for (let n = 0; n < count; n++) {
  const id = n % 60
  const base = n * width * height
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const bar = y < 32 && x < 120
      const box = x >= id * 2 && x < id * 2 + 24 && y >= 50 && y < 110
      bytes[base + y * width + x] = bar
        ? id & (1 << Math.floor(x / 20))
          ? 235
          : 16
        : box
          ? 225
          : 35 + id * 2
    }
}
function run(tool: string, args: string[], input?: Buffer) {
  return execFileSync(tool, ['-v', 'error', ...args], { cwd: dir, input, timeout: 15000, maxBuffer: 1 << 24 })
}
const boundary = [
  '-vf',
  'settb=1/90000,setpts=PTS+eq(mod(N\\,4)\\,2)',
  '-enc_time_base',
  '1/90000',
  '-fps_mode',
  'passthrough',
]
const vf = name.includes('tick')
  ? boundary.map((x) => x.replaceAll('90000', name.includes('fine') ? '9000000' : '90000'))
  : name.includes('vfr')
    ? ['-vf', 'select=not(eq(mod(n\\,5)\\,1)+eq(mod(n\\,5)\\,2))', '-fps_mode', 'vfr']
    : []
const rotated = name.includes('rotate')
const offset = name.includes('offset') ? ['-output_ts_offset', '0.5'] : []
run(
  'ffmpeg',
  [
    '-y',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    '-s',
    width + 'x' + height,
    '-r',
    String(fps),
    '-i',
    'pipe:0',
    ...vf,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '12',
    '-threads',
    '1',
    '-bf',
    name.includes('bf') ? '3' : '0',
    '-x264-params',
    'b-adapt=0',
    ...offset,
    ...(name.includes('fragment')
      ? ['-g', name.includes('many') ? '1' : '12', '-movflags', 'frag_keyframe+empty_moov']
      : []),
    rotated ? 'landscape.mp4' : 'source.mp4',
  ],
  bytes,
)
if (rotated)
  run('ffmpeg', ['-y', '-display_rotation', '90', '-i', 'landscape.mp4', '-c', 'copy', 'source.mp4'])
const data = JSON.parse(
  run('ffprobe', [
    '-select_streams',
    'v',
    '-show_entries',
    'stream=duration_ts,time_base:frame=pts,pict_type',
    '-of',
    'json',
    'source.mp4',
  ]).toString(),
) as { streams: { duration_ts: number; time_base: string }[]; frames: { pts: number; pict_type: string }[] }
const stream = data.streams[0]!
const [num, den] = stream.time_base.split('/').map(Number)
const source = {
  assetVersionId: 'v1',
  width: rotated ? height : width,
  height: rotated ? width : height,
  codedWidth: width,
  codedHeight: height,
  rotation: rotated ? 90 : 0,
  firstPts: data.frames[0]!.pts,
  durationPts: stream.duration_ts,
  timeBaseNumerator: num,
  timeBaseDenominator: den,
  endConfirmed: true,
}
const timeline = await prepareWork(dir, {
  calibration: [0, 5].map((frame) => ({ frame, near: [10, 60], far: [130, 130] })),
})
function decode(path: string) {
  const pixels = run('ffmpeg', [
    '-threads',
    '1',
    '-noautorotate',
    '-i',
    path,
    '-fps_mode',
    'passthrough',
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  return Array.from({ length: pixels.length / (width * height) }, (_, n) => {
    let id = 0
    for (let b = 0; b < 6; b++) if (pixels[(n * height + 16) * width + 10 + b * 20]! > 128) id |= 1 << b
    const near = pixels[(n * height + 80) * width + id * 2 + 12]!
    const far = pixels[(n * height + 125) * width + 20]!
    return { id, near, far }
  })
}
const inputIds = decode('source.mp4').map((frame) => frame.id)
const decoded = decode('work.mp4')
const expected = timeline.sourcePts.map((pts) => inputIds[data.frames.findIndex((f) => f.pts === pts)])
writeFileSync(
  resolve(dir, 'frames.json'),
  JSON.stringify({
    source,
    expected,
    work: decoded.map((frame) => frame.id),
    sample: decoded.at(-1),
    b: data.frames.filter((f) => f.pict_type === 'B').length,
  }),
)
