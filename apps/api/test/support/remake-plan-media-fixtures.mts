import { execFileSync } from 'node:child_process'

export function generateSyntheticMultiShotMp4(ffmpegPath: string, outPath: string): void {
  const filter = [
    'color=c=#1133aa:s=320x180:d=1:r=30[b0]',
    'color=c=white:s=60x100:d=1:r=30[s0]',
    "[b0][s0]overlay=x='20+t*180':y=40:shortest=1[v0]",
    'color=c=#aa2222:s=320x180:d=1:r=30[b1]',
    'color=c=yellow:s=60x120:d=1:r=30[s1]',
    "[b1][s1]overlay=x='220-t*150':y=30:shortest=1[v1]",
    'color=c=#118844:s=320x180:d=1:r=30,drawbox=x=120:y=40:w=80:h=100:color=cyan:t=fill[v2]',
    '[v0][v1][v2]concat=n=3:v=1:a=0[v]',
  ].join(';')
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-filter_complex',
      filter,
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3:sample_rate=48000',
      '-map',
      '[v]',
      '-map',
      '0:a',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '30',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-ar',
      '48000',
      '-shortest',
      outPath,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], timeout: 30_000 },
  )
}

export function generateReplacementPng(ffmpegPath: string, outPath: string): void {
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=#ee22cc:s=320x180:d=0.1,drawbox=x=60:y=30:w=80:h=120:color=#00eeee:t=fill',
      '-frames:v',
      '1',
      outPath,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000 },
  )
}
