import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { resolveTools } from '../../src/render/engine-support.ts'

const execFileAsync = promisify(execFile)

export type PauseTrimMedia = { sourceMp4: Buffer; sourceImage: Buffer }

export type PauseAudio = 'tone' | 'pauses' | 'no-audio'

let mediaPromise: Promise<PauseTrimMedia> | undefined

const SOURCE_ARGS = [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=360x640:rate=30:duration=6',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:sample_rate=48000:duration=6',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-b:a',
  '96k',
  '-ar',
  '48000',
  '-ac',
  '2',
  '-movflags',
  '+faststart',
]

const IMAGE_ARGS = [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'color=c=0x2255aa:size=360x640',
  '-frames:v',
  '1',
]

async function generateMedia(audio: PauseAudio): Promise<PauseTrimMedia> {
  const dir = await mkdtemp(join(tmpdir(), 'cy001b-media-'))
  try {
    const tools = resolveTools(undefined)
    const sourceMp4 = join(dir, 'source.mp4')
    const sourceImage = join(dir, 'replacement.png')
    const args =
      audio === 'pauses'
        ? [...SOURCE_ARGS, '-af', "volume=0:enable='between(t,0,0.8)+between(t,1.5,4)+gte(t,5.2)'"]
        : audio === 'no-audio'
          ? [...SOURCE_ARGS, '-an']
          : SOURCE_ARGS
    await execFileAsync(tools.ffmpegPath, args.concat(sourceMp4), { timeout: 90_000 })
    await execFileAsync(tools.ffmpegPath, IMAGE_ARGS.concat(sourceImage), { timeout: 60_000 })
    return { sourceMp4: await readFile(sourceMp4), sourceImage: await readFile(sourceImage) }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export function pauseTrimMedia(audio: PauseAudio = 'tone'): Promise<PauseTrimMedia> {
  if (audio !== 'tone') return generateMedia(audio)
  if (!mediaPromise) {
    mediaPromise = generateMedia(audio).catch((error: unknown) => {
      mediaPromise = undefined
      throw error
    })
  }
  return mediaPromise
}
