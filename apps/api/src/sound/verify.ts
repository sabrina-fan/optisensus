import { SOUND_CHANNELS, isApprovedLicense } from './constants.ts'
import type {
  SoundCompareShot,
  SoundComparison,
  SoundFrameSignature,
  SoundMixAnalysis,
  SoundOutputProbe,
  SoundShot,
  SoundSnapshot,
  SoundTimeline,
  SoundVerification,
} from './types.ts'
import { round3, round6 } from './values.ts'

type CompareInput = {
  left: Float32Array
  right: Float32Array
  shots: readonly SoundShot[]
  fps: number
  sampleRate: number
}

type CompareAccumulator = {
  diffSum: number
  leftEnergy: number
  rightEnergy: number
  cross: number
  count: number
}

function accumulate(input: CompareInput, start: number, end: number): CompareAccumulator {
  const acc: CompareAccumulator = { diffSum: 0, leftEnergy: 0, rightEnergy: 0, cross: 0, count: 0 }
  for (let sample = start; sample < end; sample++) {
    for (let channel = 0; channel < SOUND_CHANNELS; channel++) {
      const index = sample * SOUND_CHANNELS + channel
      const left = input.left[index] ?? 0
      const right = input.right[index] ?? 0
      const diff = left - right
      acc.diffSum += diff * diff
      acc.leftEnergy += left * left
      acc.rightEnergy += right * right
      acc.cross += left * right
      acc.count++
    }
  }
  return acc
}

function correlationOf(acc: CompareAccumulator): number {
  if (acc.leftEnergy === 0 && acc.rightEnergy === 0) return 1
  if (acc.leftEnergy === 0 || acc.rightEnergy === 0) return 0
  const value = acc.cross / Math.sqrt(acc.leftEnergy * acc.rightEnergy)
  return Math.round(Math.max(-1, Math.min(1, value)) * 1_000_000) / 1_000_000
}

function dbOrNull(value: number): number | null {
  return value <= 1e-9 ? null : round3(20 * Math.log10(value))
}

type ShotAccumulator = {
  shot: SoundShot
  start: number
  end: number
  acc: CompareAccumulator
}

function shotSpanOf(
  input: CompareInput,
  shot: SoundShot,
  samplesCompared: number,
): { start: number; end: number } {
  const start = Math.min(
    samplesCompared,
    Math.max(0, Math.round((shot.fromFrame * input.sampleRate) / input.fps)),
  )
  const end = Math.min(
    samplesCompared,
    Math.max(start, Math.round((shot.toFrame * input.sampleRate) / input.fps)),
  )
  return { start, end }
}

function shotAccumulators(input: CompareInput, samplesCompared: number): ShotAccumulator[] {
  return input.shots.map((shot) => {
    const { start, end } = shotSpanOf(input, shot, samplesCompared)
    return { shot, start, end, acc: accumulate(input, start, end) }
  })
}

function compareShotOf(entry: ShotAccumulator, totalDiff: number): SoundCompareShot {
  const { shot, start, end, acc } = entry
  const samples = Math.max(0, end - start)
  const denominator = acc.count || 1
  const diffRms = round6(Math.sqrt(acc.diffSum / denominator))
  return {
    index: shot.index,
    fromFrame: shot.fromFrame,
    toFrame: shot.toFrame,
    startSample: start,
    endSample: end,
    samples,
    diffRms,
    diffRmsDb: dbOrNull(diffRms),
    diffFraction: totalDiff > 0 ? round6(acc.diffSum / totalDiff) : 0,
    correlation: correlationOf(acc),
  }
}

function dominantOf(accumulators: readonly ShotAccumulator[]): { index: number; diff: number } | null {
  return accumulators.reduce<{ index: number; diff: number } | null>((best, entry) => {
    if (best === null || entry.acc.diffSum > best.diff) {
      return { index: entry.shot.index, diff: entry.acc.diffSum }
    }
    return best
  }, null)
}

function dominantFractionOf(shots: readonly SoundCompareShot[], dominantShot: number | null): number {
  if (dominantShot === null) return 0
  return shots.find((shot) => shot.index === dominantShot)?.diffFraction ?? 0
}

export function compareDecodedAudio(input: CompareInput): {
  samplesCompared: number
  identical: boolean
  diffLocalized: boolean
  dominantShot: number | null
  changedShots: number[]
  totalDiffRms: number
  totalDiffRmsDb: number | null
  shots: SoundCompareShot[]
} {
  const samplesCompared = Math.floor(Math.max(input.left.length, input.right.length) / SOUND_CHANNELS)
  // Compare the entire decoded tracks exactly once, including speech beyond the final video shot.
  const { diffSum: totalDiff, count } = accumulate(input, 0, samplesCompared)
  const accumulators = shotAccumulators(input, samplesCompared)
  const shots = accumulators.map((entry) => compareShotOf(entry, totalDiff))
  const dominant = dominantOf(accumulators)
  const identical = totalDiff === 0
  const dominantShot = identical || dominant === null || dominant.diff <= 0 ? null : dominant.index
  const totalDiffRms = round6(Math.sqrt(totalDiff / Math.max(count, 1)))
  return {
    samplesCompared,
    identical,
    diffLocalized: identical || dominantFractionOf(shots, dominantShot) >= 0.9,
    dominantShot,
    changedShots: shots.filter((shot) => shot.diffRms > 1e-5).map((shot) => shot.index),
    totalDiffRms,
    totalDiffRmsDb: dbOrNull(totalDiffRms),
    shots,
  }
}

type ComparisonResult = {
  profile: SoundSnapshot['profile']
  verification: SoundVerification
  frames: SoundFrameSignature
  output: SoundOutputProbe
  shots: SoundShot[]
  timeline: SoundTimeline
}

type ComparisonSide = {
  id: string
  revision: number
  result: ComparisonResult
}

function frameEqualityOf(
  left: ComparisonResult,
  right: ComparisonResult,
): { videoFramesEqual: boolean; timestampsEqual: boolean; pixelsEqual: boolean } {
  const timestampsEqual = left.frames.timestampsDigest === right.frames.timestampsDigest
  const pixelsEqual = left.frames.pixelsDigest === right.frames.pixelsDigest
  const videoFramesEqual = left.frames.count === right.frames.count && pixelsEqual && timestampsEqual
  return { videoFramesEqual, timestampsEqual, pixelsEqual }
}

function verificationFlagsOf(
  left: ComparisonResult,
  right: ComparisonResult,
): { voicePreserved: boolean; musicPresent: boolean; licensesApproved: boolean } {
  const leftChecks = left.verification.checks
  const rightChecks = right.verification.checks
  return {
    voicePreserved: leftChecks.voicePreserved === true && rightChecks.voicePreserved === true,
    musicPresent: leftChecks.musicSamples === true && rightChecks.musicSamples === true,
    licensesApproved: leftChecks.licensesApproved === true && rightChecks.licensesApproved === true,
  }
}

export function comparisonOf(input: {
  left: ComparisonSide
  right: ComparisonSide
  leftPcm: Float32Array
  rightPcm: Float32Array
  plan: SoundSnapshot
}): SoundComparison {
  const leftResult = input.left.result
  const rightResult = input.right.result
  const audio = compareDecodedAudio({
    left: input.leftPcm,
    right: input.rightPcm,
    shots: input.plan.shots,
    fps: input.plan.music.fps,
    sampleRate: input.plan.music.sampleRate,
  })
  const frames = frameEqualityOf(leftResult, rightResult)
  const flags = verificationFlagsOf(leftResult, rightResult)
  const checks = {
    ...frames,
    audioDecoded: audio.samplesCompared > 0,
    ...flags,
  }
  return {
    ok: Object.values(checks).every(Boolean),
    leftExportId: input.left.id,
    rightExportId: input.right.id,
    leftRevision: input.left.revision,
    rightRevision: input.right.revision,
    leftProfile: leftResult.profile,
    rightProfile: rightResult.profile,
    videoFramesEqual: frames.videoFramesEqual,
    timestampsEqual: frames.timestampsEqual,
    pixelsEqual: frames.pixelsEqual,
    identical: audio.identical,
    diffLocalized: audio.diffLocalized,
    dominantShot: audio.dominantShot,
    changedShots: audio.changedShots,
    samplesCompared: audio.samplesCompared,
    totalDiffRms: audio.totalDiffRms,
    totalDiffRmsDb: audio.totalDiffRmsDb,
    shots: audio.shots,
    checks,
  }
}

type VerifyInput = {
  plan: SoundSnapshot
  output: SoundOutputProbe
  frames: SoundFrameSignature
  mix: SoundMixAnalysis
  timeline: SoundTimeline
}

function frameChecks(input: VerifyInput): Record<string, boolean> {
  const { output, frames, timeline } = input
  return {
    videoCodec: output.video.codec === 'h264',
    videoFrames: output.video.frameCount === timeline.frameCount && frames.count === timeline.frameCount,
    videoFrameRate: Math.abs(output.video.fps - timeline.fps) <= 0.01,
    audioCodec: output.audio.codec === 'aac',
    audioSampleRate: output.audio.sampleRate === 48000 && output.audio.channels === 2,
  }
}

function durationChecks(input: VerifyInput): Record<string, boolean> {
  const { output, timeline } = input
  const voiceSeconds = input.mix.voiceSamples / input.mix.sampleRate
  const expected = Math.max(timeline.durationSeconds, voiceSeconds)
  return {
    duration: Math.abs(output.durationSeconds - expected) <= 0.3,
    videoDuration: Math.abs(output.video.durationSeconds - timeline.durationSeconds) <= 0.25,
    audioDuration: Math.abs(output.audio.durationSeconds - expected) <= 0.3,
  }
}

function musicChecks(input: VerifyInput): Record<string, boolean> {
  const { plan, mix, timeline } = input
  const expectedSamples = Math.round((timeline.frameCount * plan.music.sampleRate) / timeline.fps)
  return {
    musicSamples:
      plan.music.samples === expectedSamples &&
      plan.music.frames === timeline.frameCount &&
      plan.music.fps === timeline.fps &&
      mix.music.samples === plan.music.samples,
    musicDuration: Math.abs(plan.music.durationSeconds - timeline.durationSeconds) <= 1e-5,
  }
}

function cueChecks(input: VerifyInput): Record<string, boolean> {
  const { plan, mix } = input
  const rate = plan.music.sampleRate
  const sizesMatch = plan.cues.length === mix.cues.length
  const planSizesMatch = plan.cues.every(
    (cue) => cue.sampleStart === Math.round((cue.frame * rate) / plan.music.fps),
  )
  const applied = mix.cues.every((cue) => {
    const planned = plan.cues.find((entry) => entry.actionId === cue.actionId)
    return (
      planned !== undefined &&
      cue.frame === planned.frame &&
      cue.sampleStart === Math.round((planned.frame * rate) / plan.music.fps) &&
      cue.renderedSamples > 0
    )
  })
  const modeCues =
    plan.profile === 'natural'
      ? mix.cues.length === plan.actions.filter((action) => !action.muted).length
      : plan.profile === 'soft'
        ? plan.cues.every((cue) => {
            const action = plan.actions.find((entry) => entry.id === cue.actionId)
            return action?.softEligible === true
          })
        : mix.cues.length === 0
  return { cuePositions: sizesMatch && planSizesMatch && applied, modeCues }
}

function rightsChecks(input: VerifyInput): Record<string, boolean> {
  const { plan, mix } = input
  const licensesApproved =
    plan.catalog.every((entry) => isApprovedLicense(entry.license)) &&
    plan.cues.every((cue) => isApprovedLicense(cue.license)) &&
    plan.externalSounds.every((entry) => isApprovedLicense(entry.license)) &&
    mix.cues.every((cue) => isApprovedLicense(cue.license))
  return {
    licensesApproved,
    voicePreserved: mix.voicePreserved && mix.voiceSamples > 0 && mix.voice.samples === mix.voiceSamples,
    voiceNotMasked: mix.voiceToBedDb >= 6 && mix.voice.rmsDb > mix.bed.rmsDb,
    planDigest: /^[0-9a-f]{64}$/u.test(plan.planDigest),
  }
}

export function verifySoundOutput(input: VerifyInput): SoundVerification {
  const checks = {
    ...frameChecks(input),
    ...durationChecks(input),
    ...musicChecks(input),
    ...cueChecks(input),
    ...rightsChecks(input),
  }
  const failures = Object.entries(checks)
    .filter(([, ok]) => !ok)
    .map(([key]) => key)
  return { ok: failures.length === 0, failures, checks }
}
