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

export function generateProxyBytes(options: ProxyBytesOptions = {}) {
  return generateVideo(options, false)
}

// Keep the uploaded source decodable and consistent with the probe used by the editor.
export function generateEditorSource(width = 1080, height = 1920, fps = 30) {
  return generateVideo({ width, height, fps }, true)
}

async function generateVideo(options: ProxyBytesOptions, withAudio: boolean): Promise<Buffer> {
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
        ...(withAudio
          ? ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${durationSeconds}`]
          : []),
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        ...(withAudio ? ['-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2'] : []),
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
