import { SOUND_PROFILE_LABELS } from './constants.ts'
import type { SoundSnapshot, SoundRevisionSummary } from './types.ts'

export { buildSoundSnapshot } from './plan-build.ts'
export { validateSoundSnapshot } from './plan-validate.ts'

export function externalTrackIds(plan: SoundSnapshot) {
  const ids = new Set(plan.cues.filter((c) => !c.builtin).map((c) => c.actionId))
  if (plan.externalSounds.some((e) => e.actionId === 'music')) ids.add('music')
  return [...ids]
}

export function musicIdentity(plan: SoundSnapshot) {
  const external = plan.externalSounds.find((e) => e.actionId === 'music')
  if (external)
    return { id: external.versionId, version: null, title: external.fileName, bpm: null, key: null }
  const { id, version, title, bpm, key } = plan.music.spec
  return { id, version, title, bpm, key }
}

export function summaryOfSnapshot(input: {
  snapshot: SoundSnapshot
  revision: number
  createdAt: string
  createdByUserId: string
}): SoundRevisionSummary {
  const { snapshot, revision, createdAt, createdByUserId } = input
  const profileLabel = SOUND_PROFILE_LABELS[snapshot.profile]
  const description = `音效方案 · ${profileLabel}模式 · 保留完整口播`
  return {
    revision,
    editorRevision: snapshot.editorRevision,
    profile: snapshot.profile,
    profileLabel,
    description,
    createdAt,
    createdByUserId,
    planDigest: snapshot.planDigest,
    mutedShots: [...snapshot.mutedShots],
    actionCount: snapshot.actions.length,
    activeCueCount: snapshot.cues.length,
    externalCount: snapshot.externalSounds.length,
    durationSeconds: snapshot.music.durationSeconds,
    frameCount: snapshot.music.frames,
    fps: snapshot.music.fps,
    sources: snapshot.catalog,
    music: {
      ...musicIdentity(snapshot),
      samples: snapshot.music.samples,
      frames: snapshot.music.frames,
      fps: snapshot.music.fps,
      durationSeconds: snapshot.music.durationSeconds,
    },
  }
}
