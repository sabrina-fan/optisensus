import type { StudioAudio, StudioDraft, StudioExport } from './books/studio-types.ts'
import type { HandoffRecord } from './editor-delivery/types.ts'
import type { SoundTimeline } from './sound/types.ts'
import { isRecord, isPositiveInt, isSha256 } from './sound/values.ts'
import { SoundError } from './sound/errors.ts'

export type CreationVoice = Pick<StudioAudio, 'versionId' | 'sha256' | 'byteSize' | 'contentType'>

export function voiceSource({ versionId, sha256, byteSize, contentType }: StudioAudio): CreationVoice {
  return { versionId, sha256, byteSize, contentType }
}

export function unavailableVoice(): never {
  throw new SoundError('SOUND_ASSET_UNAVAILABLE', '原始配音不可用或无权访问。')
}

function originalTrack(film: StudioExport): CreationVoice | null {
  if (!('initialSound' in film)) return null
  const source = film.initialSound
  if (
    !isRecord(source) ||
    source.versionId !== film.source ||
    !isSha256(source.sha256) ||
    !isPositiveInt(source.byteSize) ||
    source.byteSize > 100_000_000 ||
    typeof source.contentType !== 'string' ||
    !source.contentType.startsWith('audio/')
  )
    unavailableVoice()
  return {
    versionId: film.source,
    sha256: source.sha256,
    byteSize: source.byteSize,
    contentType: source.contentType,
  }
}

function verifyHandoff(handoff: HandoffRecord, timeline: SoundTimeline) {
  const { sourceAsset } = handoff
  if (
    sourceAsset.assetId !== timeline.assetId ||
    sourceAsset.versionId !== timeline.versionId ||
    sourceAsset.sha256 !== timeline.sha256 ||
    sourceAsset.byteSize !== timeline.byteSize
  )
    unavailableVoice()
}

function matchesFilm(film: StudioExport, timeline: SoundTimeline) {
  return (
    film.sha256 === timeline.sha256 &&
    film.frames === timeline.frameCount &&
    film.fps === timeline.fps &&
    film.width === timeline.width &&
    film.height === timeline.height
  )
}

export function handoffVoice(handoff: HandoffRecord, timeline: SoundTimeline, drafts: StudioDraft[]) {
  verifyHandoff(handoff, timeline)
  const films = drafts.flatMap((d) => d.exports).filter((f) => f.filmVersionId === timeline.versionId)
  const film = films[0]
  if (!film) {
    if (handoff.metadata.bookShotEnds) unavailableVoice()
    return null
  }
  if (films.length !== 1 || film.revision !== handoff.sourceVersion || !matchesFilm(film, timeline))
    unavailableVoice()
  return originalTrack(film)
}
