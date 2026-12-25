import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { ffmpegPathForTests, ffprobePathForTests } from './hypit-fixtures.mts'

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export type WavOptions = {
  seconds?: number
  sampleRate?: number
  frequency?: number
  amplitude?: number
}

export function makeWav(options: WavOptions = {}): Buffer {
  const seconds = options.seconds ?? 1.8
  const sampleRate = options.sampleRate ?? 24_000
  const frequency = options.frequency ?? 440
  const amplitude = options.amplitude ?? 0.4
  const frames = Math.round(seconds * sampleRate)
  const output = Buffer.alloc(44 + frames * 2)
  writeWavHeader(output, frames, sampleRate)
  for (let index = 0; index < frames; index += 1) {
    const sample = Math.sin((2 * Math.PI * frequency * index) / sampleRate) * amplitude
    output.writeInt16LE(Math.round(sample * 32_767), 44 + index * 2)
  }
  return output
}

function writeWavHeader(output: Buffer, frames: number, sampleRate: number): void {
  output.write('RIFF', 0, 'ascii')
  output.writeUInt32LE(36 + frames * 2, 4)
  output.write('WAVE', 8, 'ascii')
  output.write('fmt ', 12, 'ascii')
  output.writeUInt32LE(16, 16)
  output.writeUInt16LE(1, 20)
  output.writeUInt16LE(1, 22)
  output.writeUInt32LE(sampleRate, 24)
  output.writeUInt32LE(sampleRate * 2, 28)
  output.writeUInt16LE(2, 32)
  output.writeUInt16LE(16, 34)
  output.write('data', 36, 'ascii')
  output.writeUInt32LE(frames * 2, 40)
}

export function speechAudioFixture(
  versionId: string,
  wav: Buffer,
  sampleRate = 24_000,
): Record<string, unknown> {
  const frames = (wav.length - 44) / 2
  return {
    versionId,
    format: 'wav',
    contentType: 'audio/wav',
    sha256: sha256Hex(wav),
    byteSize: wav.length,
    durationPts: frames,
    timeBaseNumerator: 1,
    timeBaseDenominator: sampleRate,
    sampleRate,
    channels: 1,
    codec: 'pcm_s16le',
  }
}

export function makeSyntheticPng(width: number, height: number, label: string): Buffer {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, width, height)
  gradient.addColorStop(0, '#0f172a')
  gradient.addColorStop(0.55, '#2563eb')
  gradient.addColorStop(1, '#0891b2')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#fbbf24'
  ctx.fillRect(Math.round(width * 0.1), Math.round(height * 0.12), Math.round(width * 0.8), 8)
  ctx.fillStyle = '#f8fafc'
  ctx.font = `bold ${Math.max(16, Math.round(width / 9))}px sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText(label, width / 2, Math.round(height * 0.5))
  return canvas.toBuffer('image/png')
}

export type Mp4Options = {
  width?: number
  height?: number
  seconds?: number
  color?: string
}

export function makeSyntheticMp4(options: Mp4Options = {}): Buffer {
  const width = options.width ?? 180
  const height = options.height ?? 320
  const seconds = options.seconds ?? 1
  const color = options.color ?? 'blue'
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-popost-mp4-'))
  const file = join(dir, 'clip.mp4')
  try {
    execFileSync(
      ffmpegPathForTests(),
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=${color}:s=${width}x${height}:r=30:d=${seconds}`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'ultrafast',
        '-movflags',
        '+faststart',
        file,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    return readFileSync(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function readZipEntries(bytes: Buffer): Map<string, Buffer> {
  const eocd = findEocd(bytes)
  const count = bytes.readUInt16LE(eocd + 10)
  let cursor = bytes.readUInt32LE(eocd + 16)
  const entries = new Map<string, Buffer>()
  for (let index = 0; index < count; index += 1) {
    cursor = readZipEntry(bytes, cursor, entries)
  }
  return entries
}

function findEocd(bytes: Buffer): number {
  const minimum = Math.max(0, bytes.length - 0x10000 - 22)
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) return offset
  }
  throw new Error('ZIP 缺少结束记录')
}

function readZipEntry(bytes: Buffer, cursor: number, entries: Map<string, Buffer>): number {
  if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error('ZIP 中央目录损坏')
  const method = bytes.readUInt16LE(cursor + 10)
  const size = bytes.readUInt32LE(cursor + 20)
  const nameLength = bytes.readUInt16LE(cursor + 28)
  const extraLength = bytes.readUInt16LE(cursor + 30)
  const commentLength = bytes.readUInt16LE(cursor + 32)
  const localOffset = bytes.readUInt32LE(cursor + 42)
  const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
  if (method !== 0) throw new Error(`ZIP 成员 ${name} 不是存储模式`)
  const data = zipEntryData(bytes, localOffset, size, name)
  entries.set(name, data)
  return cursor + 46 + nameLength + extraLength + commentLength
}

function zipEntryData(bytes: Buffer, offset: number, size: number, name: string): Buffer {
  if (bytes.readUInt32LE(offset) !== 0x04034b50) throw new Error(`ZIP 成员 ${name} 本地头损坏`)
  const nameLength = bytes.readUInt16LE(offset + 26)
  const extraLength = bytes.readUInt16LE(offset + 28)
  const start = offset + 30 + nameLength + extraLength
  return bytes.subarray(start, start + size)
}

export type ProbeStream = {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  pix_fmt?: string
  nb_read_frames?: string
  duration?: string
  sample_rate?: string
  channels?: number
}

export type MediaProbe = {
  durationSeconds: number
  streams: ProbeStream[]
}

export function probeMediaBytes(bytes: Buffer, extension = 'mp4'): MediaProbe {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-popost-probe-'))
  const file = join(dir, `media.${extension}`)
  try {
    writeFileSync(file, bytes)
    return probeMediaFile(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function probeMediaFile(file: string): MediaProbe {
  const raw = execFileSync(
    ffprobePathForTests(),
    ['-v', 'error', '-print_format', 'json', '-count_frames', '-show_format', '-show_streams', file],
    { encoding: 'utf8' },
  )
  const parsed = JSON.parse(raw) as { format?: { duration?: string }; streams?: ProbeStream[] }
  return {
    durationSeconds: Number(parsed.format?.duration ?? 0),
    streams: parsed.streams ?? [],
  }
}

export function probeMaxVolumeBytes(bytes: Buffer, start: number, duration: number): number {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-popost-vol-'))
  const file = join(dir, 'media.wav')
  try {
    writeFileSync(file, bytes)
    return probeMaxVolumeFile(file, start, duration)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function probeMaxVolumeFile(file: string, start: number, duration: number): number {
  const result = spawnSync(
    ffmpegPathForTests(),
    [
      '-hide_banner',
      '-nostats',
      '-ss',
      String(start),
      '-t',
      String(duration),
      '-i',
      file,
      '-vn',
      '-af',
      'volumedetect',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8' },
  )
  if (result.status !== 0) throw new Error(result.stderr)
  const match = /max_volume:\s*(-?inf|-?[0-9.]+) dB/u.exec(result.stderr)
  if (match === null) throw new Error('无法读取响度检测结果')
  const value = match[1]!
  return value.endsWith('inf') ? Number.NEGATIVE_INFINITY : Number(value)
}

export function seedPlatformVersion(
  platform: AssetsPlatformStub,
  ownerNamespace: string,
  input: { versionId: string; bytes: Buffer; contentType: string; fileName: string },
): string {
  return platform.seedUnregisteredVersion({ ownerNamespace, ...input })
}

export function fileBytes(entries: Map<string, Buffer>, name: string): Buffer {
  const found = entries.get(name)
  if (found === undefined) throw new Error(`ZIP 缺少成员 ${name}`)
  return found
}

export function extractAudioWavBytes(videoBytes: Buffer): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-popost-audio-'))
  const input = join(dir, 'movie.mp4')
  const output = join(dir, 'movie.wav')
  try {
    writeFileSync(input, videoBytes)
    execFileSync(
      ffmpegPathForTests(),
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        input,
        '-vn',
        '-c:a',
        'pcm_s16le',
        '-ar',
        '48000',
        '-ac',
        '2',
        output,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    return readFileSync(output)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
