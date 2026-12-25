import type { ProbedMedia } from './render/media.js'
import { SoundError } from './sound/errors.js'
import type { SoundFrameSignature, SoundOutputProbe, SoundTimeline } from './sound/types.js'
import { canonicalJson, round3, sha256Hex } from './sound/values.js'

const AUDIO_EXTENSIONS: Readonly<Record<string, string>> = {
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/aac': '.aac',
  'audio/flac': '.flac',
}

export function audioExtensionOf(contentType: string): string {
  const normalized = contentType.split(';', 1)[0]!.trim().toLowerCase()
  return AUDIO_EXTENSIONS[normalized] ?? '.bin'
}

export function decodeStereoPcm(bytes: Buffer): Float32Array {
  const usable = bytes.length - (bytes.length % 8)
  if (usable <= 0) return new Float32Array(0)
  const copy = new Uint8Array(usable)
  copy.set(bytes.subarray(0, usable))
  return new Float32Array(copy.buffer)
}

export function validateSourceProbe(probe: ProbedMedia, timeline: SoundTimeline): void {
  if (probe.video === null) {
    throw new SoundError('SOUND_MEDIA_INVALID', '源视频缺少视频流，无法混音。')
  }
  if (probe.video.codec !== 'h264') {
    throw new SoundError('SOUND_MEDIA_INVALID', '源视频编码需为 h264 才能无损保留画面。')
  }
  if (Math.abs(probe.video.frameRate - timeline.fps) > 0.01) {
    throw new SoundError('SOUND_MEDIA_INVALID', '源视频帧率与工程时间线不一致。')
  }
  if (probe.video.frameCount !== null && probe.video.frameCount !== timeline.frameCount) {
    throw new SoundError('SOUND_MEDIA_INVALID', '源视频帧数与工程时间线不一致。')
  }
  if (probe.audio === null) {
    throw new SoundError('SOUND_VOICE_MISSING', '源视频缺少口播音轨，无法保留完整口播。')
  }
}

export function outputProbeOf(probe: ProbedMedia): SoundOutputProbe {
  if (probe.video === null || probe.audio === null) {
    throw new SoundError('SOUND_OUTPUT_INVALID', '混音输出缺少视频流或音频流。')
  }
  return {
    formatName: probe.formatName,
    durationSeconds: round3(probe.durationSeconds),
    sizeBytes: probe.sizeBytes,
    video: {
      codec: probe.video.codec,
      width: probe.video.width,
      height: probe.video.height,
      fps: round3(probe.video.frameRate),
      frameCount: probe.video.frameCount ?? 0,
      pixelFormat: probe.video.pixelFormat ?? 'unknown',
      durationSeconds: round3(probe.video.durationSeconds ?? probe.durationSeconds),
    },
    audio: {
      codec: probe.audio.codec,
      sampleRate: probe.audio.sampleRate,
      channels: probe.audio.channels,
      durationSeconds: round3(probe.audio.durationSeconds ?? probe.durationSeconds),
    },
  }
}

export function frameSignatureOf(raw: Buffer): SoundFrameSignature {
  const lines = raw
    .toString('utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  const timestamps: string[] = []
  const pixels: string[] = []
  for (const line of lines) {
    const parts = line.split(',').map((part) => part.trim())
    if (parts.length < 6) {
      throw new SoundError('SOUND_OUTPUT_INVALID', '无法解析输出帧时间戳清单。')
    }
    timestamps.push(`${parts[0]},${parts[1]},${parts[2]},${parts[3]}`)
    pixels.push(`${parts[0]},${parts[4]},${parts[5]}`)
  }
  return {
    count: lines.length,
    timestampsDigest: sha256Hex(timestamps.join('\n')),
    pixelsDigest: sha256Hex(pixels.join('\n')),
  }
}

export function sameOutputProbe(left: SoundOutputProbe, right: SoundOutputProbe): boolean {
  return canonicalJson(left) === canonicalJson(right)
}

export function sameFrames(left: SoundFrameSignature, right: SoundFrameSignature): boolean {
  return (
    left.count === right.count &&
    left.timestampsDigest === right.timestampsDigest &&
    left.pixelsDigest === right.pixelsDigest
  )
}
