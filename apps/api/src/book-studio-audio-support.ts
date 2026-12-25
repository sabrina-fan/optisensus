import { sha256Hex } from './book-http-support.js'
import type { StudioAudio } from './books/studio.js'

const MAX_AUDIO_BYTES = 100_000_000
export const MIN_AUDIO_SECONDS = 0.5
export const MAX_AUDIO_SECONDS = 1800
const AUDIO_CONTENT_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/flac',
  'audio/webm',
  'audio/opus',
])

export function audioUploadValid(bytes: Buffer, contentType: string): boolean {
  if (!AUDIO_CONTENT_TYPES.has(contentType)) return false
  if (bytes.length === 0) return false
  return bytes.length <= MAX_AUDIO_BYTES
}

function roundDuration(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function zipAudioName(contentType: string): string {
  const normalized = contentType.split(';', 1)[0]!.trim().toLowerCase()
  if (normalized === 'audio/wav' || normalized === 'audio/x-wav') return 'audio.wav'
  if (normalized === 'audio/mpeg') return 'audio.mp3'
  if (normalized === 'audio/mp4' || normalized === 'audio/aac') return 'audio.m4a'
  if (normalized === 'audio/ogg' || normalized === 'audio/opus') return 'audio.ogg'
  if (normalized === 'audio/flac') return 'audio.flac'
  if (normalized === 'audio/webm') return 'audio.webm'
  return 'audio.bin'
}

export function buildStudioAudio(input: {
  id: string
  versionId: string
  bytes: Buffer
  contentType: string
  fileName: string
  duration: number
  created: string
}): StudioAudio {
  return {
    id: input.id,
    versionId: input.versionId,
    sha256: sha256Hex(input.bytes),
    byteSize: input.bytes.length,
    contentType: input.contentType,
    fileName: input.fileName,
    duration: roundDuration(input.duration),
    created: input.created,
  }
}
