import { execFileSync } from 'node:child_process'

function motionClip() {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      "testsrc2=size=1920x1080:rate=30:duration=1,drawbox=x=60:y=60:w=140:h=120:color=white:t=fill:enable='gte(n,15)'",
      '-threads',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { maxBuffer: 16000000, timeout: 20000 },
  )
}
export function calibrationMedia() {
  const bytes = motionClip()
  const oneFrame = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1920x1080:rate=30:duration=1',
      '-frames:v',
      '1',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { maxBuffer: 4000000, timeout: 20000 },
  )
  return { bytes, oneFrame }
}
