import type { SoundProfile } from './sound/types.ts'
import { buildSoundSnapshot } from './sound/plan.ts'
import { STUDIO_HEIGHT, STUDIO_WIDTH } from './books/studio-constants.ts'
import type { StudioDraft } from './books/studio-types.ts'
import { BookError } from './books/errors.ts'

type CreationSoundDraft = Pick<StudioDraft, 'title' | 'audio' | 'locked' | 'scenes' | 'revision'>

function lockedSource(draft: CreationSoundDraft) {
  const { audio, locked } = draft
  if (
    !audio ||
    !locked ||
    locked.audio !== audio.versionId ||
    locked.audioHash !== audio.sha256 ||
    locked.revision !== draft.revision
  ) {
    throw new BookError('BOOK_CREATION_SOURCE_UNAVAILABLE', '无法核对成片配音版本。')
  }
  return { audio, locked }
}

function hasSound(first: CreationSoundDraft['scenes'][number]) {
  return 'creationLayout' in first || !!first.creationSound
}
export function creationSoundPlan(
  draft: CreationSoundDraft,
  profile?: SoundProfile,
  mutedShots: number[] = [],
) {
  const { scenes } = draft
  const first = scenes[0]
  if (!first || !hasSound(first)) return null
  const { audio, locked } = lockedSource(draft)
  if (scenes.some((scene, index) => scene.from !== (scenes[index - 1]?.to ?? 0))) {
    throw new BookError('BOOK_CREATION_SOURCE_UNAVAILABLE', '成片分镜不连续。')
  }
  return buildSoundSnapshot({
    editorRevision: 0,
    profile: profile ?? first.creationSound?.profile ?? 'natural',
    mutedShots,
    externalSounds: first.creationSound?.externalSounds ?? [],
    timeline: {
      assetId: audio.id,
      versionId: audio.versionId,
      name: draft.title,
      fileName: audio.fileName,
      sha256: audio.sha256,
      byteSize: audio.byteSize,
      width: STUDIO_WIDTH,
      height: STUDIO_HEIGHT,
      frameCount: locked.frames,
      fps: locked.fps,
      durationSeconds: locked.frames / locked.fps,
      bookShotEnds: scenes.map((scene) => scene.to),
    },
  }).snapshot
}
