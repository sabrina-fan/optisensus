import { PopostError } from './errors.ts'
import type { PopostScene } from './types.ts'

export type NarrationScene = Pick<PopostScene, 'heading' | 'body' | 'narration'>

export type VoiceSource = 'uploaded' | 'synthesized' | 'none'

export function narrationTextOf(scene: NarrationScene): string {
  const explicit = scene.narration === null ? '' : scene.narration.trim()
  if (explicit.length > 0) return explicit
  return [scene.heading, scene.body]
    .filter((part) => part.length > 0)
    .join('。')
    .replace(/([！？。，,!?])。/gu, '$1')
}

export function voiceSourceOf(
  scene: Pick<PopostScene, 'audioVersionId'>,
  voiceEnabled: boolean,
): VoiceSource {
  if (scene.audioVersionId !== null) return 'uploaded'
  return voiceEnabled ? 'synthesized' : 'none'
}

export function atempoRate(speech: number, seconds: number): number {
  const rate = Math.min(1.3, (speech + 0.025) / Math.max(0.05, seconds - 0.15))
  return rate > 1 ? Number(rate.toFixed(5)) : 1
}

function assertSpokenLimit(spoken: number, index: number): void {
  if (!Number.isFinite(spoken) || spoken > 30) {
    throw new PopostError('POPOST_NARRATION_TOO_LONG', `第 ${index + 1} 段旁白超过 30 秒，请拆分为多个镜头`)
  }
}

export function extendedSeconds(seconds: number, spoken: number, index = 0): number {
  assertSpokenLimit(spoken, index)
  const fitted = Math.min(30, Math.ceil((spoken + 0.12) * 30) / 30)
  return Math.max(seconds, fitted)
}

export function framesFor(seconds: number): number {
  return Math.round(seconds * 30)
}

export function assertTotalFrames(frames: number): void {
  if (frames > 180 * 30) {
    throw new PopostError('POPOST_NARRATION_TOO_LONG', '配音后的成片超过 180 秒，请拆成两条制作')
  }
}

export function referenceTiming(
  start: number,
  seconds: number,
  speech: number,
  coverage: readonly import('./dub-gateway.ts').Interval[],
) {
  const hits = coverage.filter((span) => span.endMs > start * 1000 && span.startMs < (start + seconds) * 1000)
  const delay = hits.length
    ? Math.max(0, Math.min(hits[0]!.startMs / 1000 - start, seconds - speech / 1.32 - 0.055))
    : 0
  const end = hits.at(-1)
  const slot = end ? Math.min(seconds, end.endMs / 1000 - start) : seconds
  const rate = Math.max(1, Math.min(1.36, (speech + 0.025) / Math.max(0.05, slot - delay - 0.045)))
  return { rate: Number(rate.toFixed(5)), delayMs: Math.round(delay * 1000) }
}

export function fixedSeconds(seconds: number, spoken: number, index: number) {
  assertSpokenLimit(spoken, index)
  if (spoken > seconds + 0.005)
    throw new PopostError(
      'POPOST_NARRATION_TOO_LONG',
      `第 ${index + 1} 镜配音需要 ${spoken.toFixed(3)} 秒，超过原片 ${seconds.toFixed(3)} 秒，请缩短旁白或更换录音`,
    )
  return seconds
}
