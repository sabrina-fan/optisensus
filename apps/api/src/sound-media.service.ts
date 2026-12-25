import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Injectable } from '@nestjs/common'
import type { ProbedMedia } from './render/media.js'
import { mixSound } from './sound/mix.js'
import { SoundError } from './sound/errors.js'
import type {
  SoundFrameSignature,
  SoundMixAnalysis,
  SoundOutputProbe,
  SoundRenderResult,
  SoundSnapshot,
  SoundTimeline,
  SoundVerification,
} from './sound/types.js'
import { verifySoundOutput } from './sound/verify.js'
import { encodeWavPcm16 } from './sound/wav.js'
import { audioExtensionOf, outputProbeOf, validateSourceProbe } from './sound-media-support.js'
import {
  CHANNELS,
  decodePcm,
  frameSignature,
  makeEnv,
  mapRenderError,
  MAX_PCM_STDOUT_BYTES,
  MIN_STDOUT_BYTES,
  muxOutput,
  pcmCap,
  probe,
  SAMPLE_RATE,
  type MediaEnv,
} from './sound-media-tools.js'

export type SoundMediaRenderInput = {
  plan: SoundSnapshot
  sourceBytes: Buffer
  externalBytes: ReadonlyMap<string, Buffer>
}

export type SoundMediaRenderResult = {
  outputBytes: Buffer
  result: SoundRenderResult
}

export type SoundStoredVerifyResult = {
  output: SoundOutputProbe
  frames: SoundFrameSignature
  verification: SoundVerification
}

async function decodeExternalTracks(
  media: MediaEnv,
  plan: SoundSnapshot,
  externalBytes: ReadonlyMap<string, Buffer>,
): Promise<Map<string, Float32Array>> {
  const tracks = new Map<string, Float32Array>()
  const needed = plan.cues.filter((cue) => !cue.builtin)
  for (let index = 0; index < needed.length; index++) {
    const cue = needed[index]!
    if (tracks.has(cue.actionId)) continue
    const bytes = externalBytes.get(cue.actionId)
    const resolved = plan.externalSounds.find((entry) => entry.actionId === cue.actionId)
    if (!bytes || !resolved) {
      throw new SoundError('SOUND_RENDER_FAILED', `缺少外部音效素材：${cue.actionId}`)
    }
    const path = join(media.workRoot, `external-${index}${audioExtensionOf(resolved.contentType)}`)
    await writeFile(path, bytes, { mode: 0o444 })
    const pcm = await decodePcm(media, path, {
      label: `外部音效 ${cue.actionId}`,
      maxOutputBytes: Math.max(MIN_STDOUT_BYTES, Math.min(MAX_PCM_STDOUT_BYTES, bytes.length * 8)),
      errorCode: 'SOUND_RENDER_FAILED',
    })
    tracks.set(cue.actionId, pcm)
  }
  return tracks
}

function musicSummary(plan: SoundSnapshot): SoundRenderResult['music'] {
  return {
    specId: plan.music.spec.id,
    version: plan.music.spec.version,
    title: plan.music.spec.title,
    bpm: plan.music.spec.bpm,
    key: plan.music.spec.key,
    frames: plan.music.frames,
    fps: plan.music.fps,
    samples: plan.music.samples,
    durationSeconds: plan.music.durationSeconds,
  }
}

function buildResult(input: {
  plan: SoundSnapshot
  mix: SoundMixAnalysis
  output: SoundOutputProbe
  frames: SoundFrameSignature
}): SoundRenderResult {
  const { plan, mix, output, frames } = input
  const verification = verifySoundOutput({
    plan,
    output,
    frames,
    mix,
    timeline: plan.timeline,
  })
  if (!verification.ok) {
    throw new SoundError('SOUND_OUTPUT_INVALID', `混音输出校验失败：${verification.failures.join(',')}`)
  }
  return {
    formatVersion: 1,
    editorRevision: plan.editorRevision,
    planDigest: plan.planDigest,
    profile: plan.profile,
    timeline: plan.timeline,
    shots: plan.shots,
    music: musicSummary(plan),
    mix,
    output,
    frames,
    verification,
  }
}

@Injectable()
export class SoundMediaService {
  async render(input: SoundMediaRenderInput): Promise<SoundMediaRenderResult> {
    const workRoot = await mkdtemp(join(tmpdir(), 'optisensus-sound-'))
    try {
      const media = await makeEnv(workRoot)
      return await this.renderIn(media, input)
    } finally {
      await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }

  private async renderIn(media: MediaEnv, input: SoundMediaRenderInput): Promise<SoundMediaRenderResult> {
    const { plan, sourceBytes, externalBytes } = input
    const sourcePath = join(media.workRoot, 'source.mp4')
    await writeFile(sourcePath, sourceBytes, { mode: 0o444 })
    let probeResult: ProbedMedia
    try {
      probeResult = await probe(media, sourcePath, false)
    } catch (error) {
      if (error instanceof SoundError) throw error
      return mapRenderError(error, 'SOUND_MEDIA_INVALID', '源视频探测')
    }
    validateSourceProbe(probeResult, plan.timeline)
    const voice = await decodePcm(media, sourcePath, {
      label: '解码口播',
      maxOutputBytes: pcmCap(probeResult.durationSeconds),
      errorCode: 'SOUND_VOICE_MISSING',
    })
    const tracks = await decodeExternalTracks(media, plan, externalBytes)
    const mixed = mixSound({ plan, voice, externalTracks: tracks })
    const wavPath = join(media.workRoot, 'mix.wav')
    await writeFile(wavPath, encodeWavPcm16(mixed.mixed, SAMPLE_RATE, CHANNELS), { mode: 0o444 })
    const outputPath = join(media.workRoot, 'output.mp4')
    await muxOutput(media, sourcePath, wavPath, outputPath)
    const outputProbe = outputProbeOf(await probe(media, outputPath, true))
    const frames = await frameSignature(media, outputPath, plan.timeline.frameCount)
    const outputBytes = await readFile(outputPath)
    const result = buildResult({ plan, mix: mixed.analysis, output: outputProbe, frames })
    return { outputBytes, result }
  }

  async verifyStored(input: {
    plan: SoundSnapshot
    timeline: SoundTimeline
    mix: SoundMixAnalysis
    outputBytes: Buffer
  }): Promise<SoundStoredVerifyResult> {
    const workRoot = await mkdtemp(join(tmpdir(), 'optisensus-sound-verify-'))
    try {
      const media = await makeEnv(workRoot)
      const outputPath = join(media.workRoot, 'output.mp4')
      await writeFile(outputPath, input.outputBytes, { mode: 0o444 })
      const output = outputProbeOf(await probe(media, outputPath, true))
      const frames = await frameSignature(media, outputPath, input.timeline.frameCount)
      const verification = verifySoundOutput({
        plan: input.plan,
        output,
        frames,
        mix: input.mix,
        timeline: input.timeline,
      })
      return { output, frames, verification }
    } finally {
      await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }

  async decodeOutputAudio(outputBytes: Buffer): Promise<Float32Array> {
    const workRoot = await mkdtemp(join(tmpdir(), 'optisensus-sound-decode-'))
    try {
      const media = await makeEnv(workRoot)
      const outputPath = join(media.workRoot, 'output.mp4')
      await writeFile(outputPath, outputBytes, { mode: 0o444 })
      return await decodePcm(media, outputPath, {
        label: '解码导出音轨',
        maxOutputBytes: MAX_PCM_STDOUT_BYTES,
        errorCode: 'SOUND_RENDER_FAILED',
      })
    } finally {
      await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }
}
