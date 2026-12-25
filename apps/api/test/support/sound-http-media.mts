import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpegPathForTests, ffprobePathForTests } from './hypit-fixtures.mts'

export type IndependentProbe = {
  format: { duration?: string; size?: string; format_name?: string }
  streams: {
    codec_type?: string
    codec_name?: string
    width?: number
    height?: number
    avg_frame_rate?: string
    nb_read_frames?: string
    sample_rate?: string
    channels?: number
    duration?: string
  }[]
}

function withTempFile<T>(bytes: Buffer, run: (path: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-sound-test-'))
  try {
    const path = join(dir, 'media.bin')
    writeFileSync(path, bytes)
    return run(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function downloadBytes(url: string): Promise<Buffer> {
  const response = await fetch(url, { redirect: 'error' })
  assert.equal(response.ok, true, `下载导出失败: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

export function independentProbe(bytes: Buffer): IndependentProbe {
  return withTempFile(bytes, (path) => {
    const result = spawnSync(
      ffprobePathForTests(),
      ['-v', 'error', '-count_frames', '-print_format', 'json', '-show_format', '-show_streams', path],
      { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 },
    )
    assert.equal(result.status, 0, `ffprobe 失败: ${result.stderr}`)
    return JSON.parse(result.stdout) as IndependentProbe
  })
}

export function independentDecodeAudio(bytes: Buffer): Float32Array {
  return withTempFile(bytes, (path) => {
    const result = spawnSync(
      ffmpegPathForTests(),
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-i',
        path,
        '-map',
        '0:a:0',
        '-vn',
        '-f',
        'f32le',
        '-acodec',
        'pcm_f32le',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-',
      ],
      { timeout: 30_000, maxBuffer: 64 * 1024 * 1024 },
    )
    assert.equal(result.status, 0, `ffmpeg 解码失败: ${result.stderr?.toString()}`)
    const stdout = result.stdout as Buffer
    const usable = stdout.length - (stdout.length % 8)
    const copy = new Uint8Array(usable)
    copy.set(stdout.subarray(0, usable))
    return new Float32Array(copy.buffer)
  })
}

function samplesOf(pcm: Float32Array): number {
  return Math.floor(pcm.length / 2)
}

export function rmsDbBetween(pcm: Float32Array, startSample: number, endSample: number): number {
  const start = Math.max(0, Math.min(samplesOf(pcm), startSample))
  const end = Math.max(start, Math.min(samplesOf(pcm), endSample))
  if (end <= start) return -120
  let sum = 0
  for (let index = start * 2; index < end * 2; index++) {
    const value = pcm[index]!
    sum += value * value
  }
  const rms = Math.sqrt(sum / ((end - start) * 2))
  return rms <= 1e-7 ? -120 : 20 * Math.log10(rms)
}

export function correlationBetween(
  left: Float32Array,
  right: Float32Array,
  startSample: number,
  endSample: number,
): number {
  const start = Math.max(0, startSample)
  const end = Math.min(samplesOf(left), samplesOf(right), endSample)
  let leftEnergy = 0
  let rightEnergy = 0
  let cross = 0
  for (let index = start * 2; index < end * 2; index++) {
    const a = left[index] ?? 0
    const b = right[index] ?? 0
    leftEnergy += a * a
    rightEnergy += b * b
    cross += a * b
  }
  if (leftEnergy === 0 && rightEnergy === 0) return 1
  if (leftEnergy === 0 || rightEnergy === 0) return 0
  return cross / Math.sqrt(leftEnergy * rightEnergy)
}

export function diffRmsBetween(
  left: Float32Array,
  right: Float32Array,
  startSample: number,
  endSample: number,
): number {
  const start = Math.max(0, startSample)
  const end = Math.min(samplesOf(left), samplesOf(right), endSample)
  if (end <= start) return 0
  let sum = 0
  for (let index = start * 2; index < end * 2; index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    sum += diff * diff
  }
  return Math.sqrt(sum / ((end - start) * 2))
}
