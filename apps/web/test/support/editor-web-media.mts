import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type ProxyBytesOptions = {
  durationSeconds?: number | undefined
  width?: number | undefined
  height?: number | undefined
  fps?: number | undefined
}

export async function generateProxyBytes(options: ProxyBytesOptions = {}): Promise<Buffer> {
  const durationSeconds = options.durationSeconds ?? 2
  const width = options.width ?? 404
  const height = options.height ?? 720
  const fps = options.fps ?? 24
  const work = await mkdtemp(join(tmpdir(), 'cy001-proxy-'))
  try {
    const output = join(work, 'proxy.mp4')
    await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=size=${width}x${height}:rate=${fps}:duration=${durationSeconds}`,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        output,
      ],
      { timeout: 60000 },
    )
    return await readFile(output)
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function generateReplacementPng(): Promise<Buffer> {
  const work = await mkdtemp(join(tmpdir(), 'cy001-image-'))
  try {
    const output = join(work, 'replacement.png')
    await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=240x426:rate=1', '-frames:v', '1', output],
      { timeout: 60000 },
    )
    return await readFile(output)
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}
