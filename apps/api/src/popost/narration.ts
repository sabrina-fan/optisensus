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

export function assertSpokenLimit(spoken: number, index: number): void {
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
