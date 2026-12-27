import { join } from 'node:path'
import { ffmpegRun, type MediaContext } from './media-run.ts'
import type { VoicePlan } from './voice-plan.ts'

function audioTrackFilter(position: number, delayMs: number): string {
  return (
    `[${position}:a]aresample=48000,` +
    `aformat=sample_fmts=fltp:channel_layouts=stereo,` +
    `adelay=${delayMs}:all=1[a${position}]`
  )
}

async function mixSilence(workDir: string, total: string, ctx: MediaContext): Promise<string> {
  const output = join(workDir, 'mix.wav')
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-t',
      total,
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      output,
    ],
    '静音音轨生成',
  )
  return output
}

export async function mixAudio(
  input: { voices: readonly VoicePlan[]; workDir: string; ctx: MediaContext },
  total: string,
): Promise<string> {
  const inputs: string[] = []
  const chains: string[] = []
  const labels: string[] = []
  const bed = input.voices[0]?.dub?.bed
  if (bed) {
    inputs.push('-i', bed)
    chains.push(audioTrackFilter(0, 0))
    labels.push('[a0]')
  }
  let startFrame = 0
  for (const voice of input.voices) {
    if (voice.wavPath !== null) {
      const position = inputs.length / 2
      inputs.push('-i', voice.wavPath)
      chains.push(audioTrackFilter(position, Math.round((startFrame / 30) * 1000)))
      labels.push(`[a${position}]`)
    }
    startFrame += voice.frames
  }
  if (inputs.length === 0) return mixSilence(input.workDir, total, input.ctx)
  const mixed =
    labels.length === 1
      ? `${labels[0]}apad`
      : `${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0,apad`
  const filter = `${chains.join(';')};${mixed},atrim=0:${total},asetpts=PTS-STARTPTS[out]`
  const output = join(input.workDir, 'mix.wav')
  await ffmpegRun(
    input.ctx,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...inputs,
      '-filter_complex',
      filter,
      '-map',
      '[out]',
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      output,
    ],
    '旁白混音',
  )
  return output
}
