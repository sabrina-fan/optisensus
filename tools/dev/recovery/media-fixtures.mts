import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { IntegrationError, ensureDir } from '../integration/safety.mts'
import { sha256Hex } from './platform.mts'

const FFMPEG = process.env.OPTISENSUS_RECOVERY_FFMPEG ?? 'ffmpeg'
const COMMAND_TIMEOUT_MS = 30_000

function run(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      if (settled) return
      settled = true
      reject(new IntegrationError('MEDIA_FIXTURE_TIMEOUT', 'ffmpeg 生成合成素材超时'))
    }, COMMAND_TIMEOUT_MS)
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8').slice(-2000)
    })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new IntegrationError('MEDIA_FIXTURE_FAILED', `ffmpeg 启动失败：${error.message.slice(0, 200)}`))
    })
    child.once('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code === 0) resolvePromise()
      else
        reject(new IntegrationError('MEDIA_FIXTURE_FAILED', `ffmpeg 退出码 ${code}：${stderr.slice(-300)}`))
    })
  })
}

export type SyntheticClip = {
  readonly path: string
  readonly bytes: Buffer
  readonly sha256: string
  readonly fileName: string
}

export async function generateSyntheticClip(
  dir: string,
  name: string,
  color: string,
  durationSeconds = 1,
): Promise<SyntheticClip> {
  await ensureDir(dir, 0o700)
  const fileName = `qa-rec-${name}.mp4`
  const path = resolve(dir, fileName)
  await run(FFMPEG, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=${color}:s=320x180:r=10:d=${String(durationSeconds)}`,
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    path,
  ])
  const bytes = await readFile(path)
  if (bytes.length === 0) throw new IntegrationError('MEDIA_FIXTURE_FAILED', '合成视频为空')
  return { path, bytes, sha256: sha256Hex(bytes), fileName }
}

export type SyntheticJpeg = {
  readonly path: string
  readonly bytes: Buffer
  readonly sha256: string
  readonly fileName: string
  readonly width: number
  readonly height: number
}

export async function generateSyntheticJpeg(
  dir: string,
  name: string,
  color = 'blue',
): Promise<SyntheticJpeg> {
  await ensureDir(dir, 0o700)
  const fileName = `qa-rec-${name}.jpg`
  const path = resolve(dir, fileName)
  await run(FFMPEG, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=${color}:s=320x180`,
    '-frames:v',
    '1',
    '-q:v',
    '5',
    path,
  ])
  const bytes = await readFile(path)
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new IntegrationError('MEDIA_FIXTURE_FAILED', '合成 JPEG 缺少 JPEG 魔数')
  }
  return { path, bytes, sha256: sha256Hex(bytes), fileName, width: 320, height: 180 }
}
