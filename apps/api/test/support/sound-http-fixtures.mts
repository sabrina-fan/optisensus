import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpegPathForTests } from './hypit-fixtures.mts'

let cachedVideo: Buffer | undefined
let cachedAudio: Buffer | undefined

function runFfmpeg(args: string[]): void {
  const result = spawnSync(ffmpegPathForTests(), args, { encoding: 'utf8', timeout: 30_000 })
  assert.equal(result.status, 0, `合成测试媒体生成失败: ${result.stderr}`)
}

export function syntheticNarratedVideo(): Buffer {
  if (cachedVideo) return Buffer.from(cachedVideo)
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-sound-fixture-'))
  try {
    const output = join(dir, 'source.mp4')
    runFfmpeg([
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=30:duration=2',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=220:sample_rate=48000:duration=2',
      '-af',
      'volume=2.4',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-shortest',
      '-movflags',
      '+faststart',
      output,
    ])
    cachedVideo = readFileSync(output)
    return Buffer.from(cachedVideo)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function writeWavHeader(buffer: Buffer, dataBytes: number, sampleRate: number, channels: number): void {
  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataBytes, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(channels, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * channels * 2, 28)
  buffer.writeUInt16LE(channels * 2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataBytes, 40)
}

export function syntheticExternalAudio(): Buffer {
  if (cachedAudio) return Buffer.from(cachedAudio)
  const sampleRate = 48000
  const channels = 2
  const samples = Math.round(0.2 * sampleRate)
  const buffer = Buffer.alloc(44 + samples * channels * 2)
  writeWavHeader(buffer, samples * channels * 2, sampleRate, channels)
  for (let index = 0; index < samples; index++) {
    const time = index / sampleRate
    const envelope = Math.min(1, time / 0.002) * Math.exp(-time * 14)
    const value =
      envelope * (0.5 * Math.sin(2 * Math.PI * 880 * time) + 0.2 * Math.sin(2 * Math.PI * 1320 * time))
    const pcm = Math.max(-32768, Math.min(32767, Math.round(value * 32767)))
    buffer.writeInt16LE(pcm, 44 + index * channels * 2)
    buffer.writeInt16LE(pcm, 44 + index * channels * 2 + 2)
  }
  cachedAudio = buffer
  return Buffer.from(cachedAudio)
}
