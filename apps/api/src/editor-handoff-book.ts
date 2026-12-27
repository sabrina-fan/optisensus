import type { StudioDraft } from './books/studio.js'
import { bookTiming } from './book-handoff-timing.js'
import type { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { EditorDeliveryError } from './editor-delivery/errors.js'
import type { HandoffInput, HandoffMetadata, HandoffRecord, HandoffScope } from './editor-delivery/types.js'
import type { EditorAssetRef, EditorSnapshot } from './editor/types.js'

function matchesTimeline(
  input: HandoffInput,
  source: Pick<EditorSnapshot['source'], 'width' | 'height' | 'fps' | 'frameCount'>,
) {
  return (
    source.width === input.width &&
    source.height === input.height &&
    source.fps === input.fps &&
    source.frameCount === input.frameCount
  )
}

export function assertBookReplay(
  input: HandoffInput,
  handoff: HandoffRecord,
  initial: EditorSnapshot['source'] | undefined,
) {
  if (
    !initial ||
    initial.asset.assetId !== input.sourceAsset.assetId ||
    initial.asset.versionId !== input.sourceAsset.versionId ||
    initial.asset.sha256 !== handoff.sourceAsset.sha256 ||
    handoff.metadata.book?.bookId !== input.bookId ||
    handoff.sourceAsset.assetId !== input.sourceAsset.assetId ||
    handoff.sourceAsset.versionId !== input.sourceAsset.versionId ||
    !matchesTimeline(input, initial)
  )
    throw new EditorDeliveryError('HANDOFF_SOURCE_MISSING')
}

function sourceFilm(drafts: StudioDraft[], sourceId: string, versionId: string) {
  const films = drafts.flatMap((draft) => draft.exports.map((film) => ({ draft, film })))
  const matches = films.filter(({ film }) => film.filmVersionId === versionId)
  const namedFilm = films.find(({ film }) => film.id === sourceId)
  const namedDraft = drafts.find((draft) => draft.id === sourceId)
  // 历史手工素材可能没有工作室导出记录，不能从当前稿猜测镜界。
  if (!matches.length && !namedFilm && !namedDraft) return null
  const match = matches[0]
  if (
    !match ||
    matches.length !== 1 ||
    (namedFilm && namedFilm !== match) ||
    (namedDraft && namedDraft !== match.draft)
  ) {
    throw new EditorDeliveryError('HANDOFF_SOURCE_MISSING')
  }
  return match
}

export async function bookHandoffMetadata(
  database: EditorDeliveryDatabaseService,
  scope: HandoffScope,
  input: HandoffInput,
  source: EditorAssetRef,
): Promise<HandoffMetadata> {
  if (input.sourceKind !== 'book-draft') return { module: input.sourceKind }
  if (!input.bookId) throw new EditorDeliveryError('HANDOFF_BOOK_NOT_FOUND')
  const origin = await database.bookSource(scope, input.bookId)
  if (!origin) throw new EditorDeliveryError('HANDOFF_BOOK_NOT_FOUND')
  const metadata: HandoffMetadata = { module: input.sourceKind, book: origin.book }
  const match = sourceFilm(origin.drafts, input.sourceId, source.versionId)
  if (!match) return metadata
  const { draft, film } = match
  if (
    film.sha256 !== source.sha256 ||
    film.revision !== input.sourceVersion ||
    !matchesTimeline(input, { ...film, frameCount: film.frames })
  )
    throw new EditorDeliveryError('HANDOFF_SOURCE_MISSING')
  try {
    return { ...metadata, ...bookTiming(draft, film) }
  } catch {
    throw new EditorDeliveryError('HANDOFF_SOURCE_MISSING')
  }
}
