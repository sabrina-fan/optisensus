import { prepareDub, type DubMediaInput, type PreparedDub } from './dub-media.ts'
import type { SpeechOrders } from './speech-orders.ts'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sha256Hex } from './canonical.ts'
import { PopostError } from './errors.ts'
import { ffmpegRun, isTimeoutError, probeMedia, type MediaContext } from './media-run.ts'
import {
  assertTotalFrames,
  atempoRate,
  extendedSeconds,
  fixedSeconds,
  referenceTiming,
  framesFor,
  narrationTextOf,
  voiceSourceOf,
  type VoiceSource,
} from './narration.ts'
import type { PopostScene } from './types.ts'

export type VoicePlan = {
  dub?: PreparedDub
  index: number
  seconds: number
  frames: number
  voiceSource: VoiceSource
  wavPath: string | null
  wavFile: string | null
  audio: Record<string, unknown> | null
}

export type VoicePlanInput = DubMediaInput & {
  prepared?: PreparedDub
  snapshotDigest: string
  orders: SpeechOrders
}

export type VoicePlanResult = {
  scenes: VoicePlan[]
  totalFrames: number
  durationSeconds: number
}

const SYNTHESIS_FAILED = '授权语音合成音频无效'

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function silencePlan(index: number, seconds: number, video: boolean): VoicePlan {
  return {
    index,
    seconds,
    frames: video ? framesFor(seconds) : 0,
    voiceSource: 'none',
    wavPath: null,
    wavFile: null,
    audio: null,
  }
}

function synthesisKey(snapshotDigest: string, index: number, text: string): string {
  return `pp-${snapshotDigest.slice(0, 40)}-${index}-${sha256Hex(text).slice(0, 16)}`
}

async function probeWav(
  ctx: MediaContext,
  path: string,
  code: 'POPOST_MEDIA_INVALID' | 'POPOST_SPEECH_FAILED',
): Promise<number> {
  let probe
  try {
    probe = await probeMedia(ctx, path)
  } catch (error) {
    if (isTimeoutError(error)) throw error
    throw new PopostError(code, code === 'POPOST_MEDIA_INVALID' ? '上传配音无法读取' : SYNTHESIS_FAILED)
  }
  return probe.durationSeconds
}

async function transcodeVoice(
  ctx: MediaContext,
  input: { raw: string; wavPath: string; filters: string[]; label: string },
  code: 'POPOST_MEDIA_INVALID' | 'POPOST_SPEECH_FAILED',
): Promise<void> {
  try {
    await ffmpegRun(
      ctx,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        input.raw,
        '-vn',
        '-t',
        '31',
        ...input.filters,
        '-ac',
        '1',
        '-ar',
        '44100',
        '-c:a',
        'pcm_s16le',
        input.wavPath,
      ],
      input.label,
    )
  } catch (error) {
    if (isTimeoutError(error)) throw error
    throw new PopostError(
      code,
      code === 'POPOST_MEDIA_INVALID' ? '上传配音无法解码或格式不支持' : SYNTHESIS_FAILED,
    )
  }
}

async function uploadedPlan(
  input: VoicePlanInput,
  index: number,
  audioVersionId: string,
): Promise<VoicePlan> {
  const scene = input.spec.scenes[index]!
  const downloaded = await input.platform.downloadInput(input.caller, audioVersionId, 'POPOST_MEDIA_INVALID')
  if (!downloaded.version.contentType.toLowerCase().startsWith('audio/')) {
    throw new PopostError('POPOST_MEDIA_INVALID', '上传配音不是音频素材')
  }
  const raw = join(input.workDir, `voice-${index}.input`)
  const wavPath = join(input.assetsDir, `voice-${index}.wav`)
  await writeFile(raw, downloaded.bytes)
  await transcodeVoice(
    input.ctx,
    { raw, wavPath, filters: [], label: `第 ${index + 1} 段配音转码` },
    'POPOST_MEDIA_INVALID',
  )
  const spoken = await probeWav(input.ctx, wavPath, 'POPOST_MEDIA_INVALID')
  const seconds = (input.spec.dub ? fixedSeconds : extendedSeconds)(scene.seconds, spoken, index)
  return {
    index,
    seconds,
    frames: framesFor(seconds),
    voiceSource: 'uploaded',
    wavPath,
    wavFile: `voice-${index}.wav`,
    audio: {
      source: 'uploaded',
      sourceVersionId: audioVersionId,
      materialId: `voice-${index}`,
      file: `assets/voice-${index}.wav`,
      rate: 1,
      spokenSeconds: round3(spoken),
    },
  }
}

async function speechAudioOf(input: VoicePlanInput, index: number, scene: PopostScene) {
  const voice = input.spec.voice
  if (voice.voice === null || voice.profileKey === null) {
    throw new PopostError('POPOST_INVALID_INPUT', '开启旁白需要授权音色与模型配置')
  }
  const text = narrationTextOf(scene)
  if (text.length === 0) throw new PopostError('POPOST_NARRATION_EMPTY', '旁白为空，请填写旁白或正文')
  const synthesis = await input.speech.synthesize({
    orders: input.orders,
    index,
    caller: input.caller,
    scope: input.scope,
    text,
    voice: voice.voice,
    profileKey: voice.profileKey,
    parameters: voice.parameters,
    idempotencyKey: synthesisKey(input.snapshotDigest, index, text),
  })
  const audio = synthesis.audio
  if (audio === null) throw new PopostError('POPOST_SPEECH_FAILED', SYNTHESIS_FAILED)
  const speechSeconds = (audio.durationPts * audio.timeBaseNumerator) / audio.timeBaseDenominator
  if (!Number.isFinite(speechSeconds) || speechSeconds <= 0) {
    throw new PopostError('POPOST_SPEECH_FAILED', SYNTHESIS_FAILED)
  }
  const downloaded = await input.platform.downloadInput(input.caller, audio.versionId, 'POPOST_SPEECH_FAILED')
  if (downloaded.bytes.length !== audio.byteSize || sha256Hex(downloaded.bytes) !== audio.sha256) {
    throw new PopostError('POPOST_SPEECH_FAILED', SYNTHESIS_FAILED)
  }
  return { synthesis, audio, text, speechSeconds, bytes: downloaded.bytes }
}

async function fitSpeech(
  input: VoicePlanInput,
  index: number,
  scene: PopostScene,
  speechSeconds: number,
  bytes: Buffer,
) {
  const raw = join(input.workDir, `voice-${index}.input`)
  const wavPath = join(input.assetsDir, `voice-${index}.wav`)
  await writeFile(raw, bytes)
  const start = input.spec.scenes.slice(0, index).reduce((frames, s) => frames + framesFor(s.seconds), 0) / 30
  const { rate, delayMs } = input.spec.dub
    ? referenceTiming(
        start,
        scene.seconds,
        speechSeconds,
        input.spec.dub.align ? (input.prepared?.audit.vad?.coverage ?? []) : [],
      )
    : { rate: atempoRate(speechSeconds, scene.seconds), delayMs: 0 }
  const chain = []
  if (rate > 1) chain.push('atempo=' + rate.toFixed(5))
  if (delayMs) chain.push('adelay=' + delayMs + ':all=1')
  const filters = chain.length ? ['-af', chain.join(',')] : []
  await transcodeVoice(
    input.ctx,
    { raw, wavPath, filters, label: `第 ${index + 1} 段自动旁白处理` },
    'POPOST_SPEECH_FAILED',
  )
  const spoken = await probeWav(input.ctx, wavPath, 'POPOST_SPEECH_FAILED')
  return { wavPath, rate, spoken, delayMs }
}

async function synthesizedPlan(input: VoicePlanInput, index: number): Promise<VoicePlan> {
  const scene = input.spec.scenes[index]!
  const prepared = await speechAudioOf(input, index, scene)
  const fitted = await fitSpeech(input, index, scene, prepared.speechSeconds, prepared.bytes)
  const seconds = (input.spec.dub ? fixedSeconds : extendedSeconds)(scene.seconds, fitted.spoken, index)
  return {
    index,
    seconds,
    frames: framesFor(seconds),
    voiceSource: 'synthesized',
    wavPath: fitted.wavPath,
    wavFile: `voice-${index}.wav`,
    audio: {
      source: 'synthesized',
      sourceVersionId: prepared.audio.versionId,
      synthesisId: prepared.synthesis.synthesisId,
      modelInvocationId: prepared.synthesis.modelInvocationId,
      materialId: `voice-${index}`,
      file: `assets/voice-${index}.wav`,
      rate: fitted.rate,
      ...(input.spec.dub ? { delayMs: fitted.delayMs } : {}),
      spokenSeconds: round3(fitted.spoken),
      text: prepared.text,
      voice: prepared.synthesis.voice,
      profileKey: prepared.synthesis.profileKey,
      parameters: prepared.synthesis.parameters,
      metering: prepared.synthesis.metering,
    },
  }
}

async function videoScenes(input: VoicePlanInput): Promise<VoicePlan[]> {
  const plans: VoicePlan[] = []
  for (let index = 0; index < input.spec.scenes.length; index += 1) {
    const scene = input.spec.scenes[index]!
    input.signal?.throwIfAborted()
    const source = voiceSourceOf(scene, input.spec.voice.enabled)
    if (source === 'uploaded' && scene.audioVersionId !== null) {
      plans.push(await uploadedPlan(input, index, scene.audioVersionId))
    } else if (source === 'synthesized') {
      plans.push(await synthesizedPlan(input, index))
    } else {
      plans.push(silencePlan(index, scene.seconds, true))
    }
  }
  return plans
}

export async function planVoiceScenes(input: VoicePlanInput): Promise<VoicePlanResult> {
  if (input.spec.format !== 'video') {
    return {
      scenes: input.spec.scenes.map((scene, index) => silencePlan(index, scene.seconds, false)),
      totalFrames: 0,
      durationSeconds: 0,
    }
  }
  const prepared = input.spec.dub ? await prepareDub(input, input.spec.dub) : undefined
  const scenes = await videoScenes(prepared ? { ...input, prepared } : input)
  if (prepared) scenes[0]!.dub = prepared
  const totalFrames = scenes.reduce((sum, plan) => sum + plan.frames, 0)
  assertTotalFrames(totalFrames)
  return {
    scenes,
    totalFrames,
    durationSeconds: round3(totalFrames / 30),
  }
}
