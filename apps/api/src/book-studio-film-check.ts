import { join } from 'node:path'
import { BookError } from './books/errors.js'
import type { ProbedMedia } from './render/media.js'

type FilmSpec = {
  fps: number
  width: number
  height: number
  frames: number
}

export function filmEncodeArgs(
  fps: number,
  paths: { framesDir: string; audioPath: string; outputPath: string },
  duration: number,
): string[] {
  return [
    '-y',
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-framerate',
    String(fps),
    '-i',
    join(paths.framesDir, 'frame-%05d.jpg'),
    '-i',
    paths.audioPath,
    '-t',
    duration.toFixed(6),
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-vf',
    'scale=in_range=full:out_range=limited,format=yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(fps),
    '-threads',
    '1',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-af',
    'apad',
    '-movflags',
    '+faststart',
    paths.outputPath,
  ]
}

export function filmDecodeArgs(outputPath: string): string[] {
  return ['-v', 'error', '-xerror', '-protocol_whitelist', 'file', '-i', outputPath, '-f', 'null', '-']
}

function videoStreamValid(video: NonNullable<ProbedMedia['video']>, input: FilmSpec): boolean {
  if (video.codec !== 'h264') return false
  if (video.width !== input.width) return false
  if (video.height !== input.height) return false
  if (Math.abs(video.frameRate - input.fps) >= 0.01) return false
  return video.frameCount === input.frames
}

function audioTailValid(audio: NonNullable<ProbedMedia['audio']>, duration: number): boolean {
  if (audio.codec !== 'aac') return false
  if (audio.durationSeconds === null) return true
  return audio.durationSeconds >= duration - 0.25
}

function filmProbeValid(input: FilmSpec, probed: ProbedMedia, duration: number): boolean {
  if (probed.video === null || probed.audio === null) return false
  if (!videoStreamValid(probed.video, input)) return false
  if (Math.abs(probed.durationSeconds - duration) > 0.25) return false
  return audioTailValid(probed.audio, duration)
}

export function assertFilmProbe(input: FilmSpec, probed: ProbedMedia, duration: number): void {
  if (!filmProbeValid(input, probed, duration)) {
    throw new BookError('BOOK_RENDER_FAILED', '成片参数校验失败，请重试。')
  }
}
