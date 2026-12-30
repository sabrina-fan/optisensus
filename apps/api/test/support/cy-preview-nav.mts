import { emptyStudioState } from '../../src/books/studio-constants.ts'
import { draftWithSource } from '../book-studio-source-fixture.mts'
import { handoffPayloadOf } from './editor-delivery-fixtures.mts'

export async function seedBookFilm(
  url: string,
  workspaceId: string,
  ownerNamespace: string,
  bookId: string,
  asset: { assetId: string; versionId: string; sha256: string },
) {
  const { connectBookStore } = (await import(
    new URL('../../dist/book-store.js', import.meta.url).href
  )) as typeof import('../../src/book-store.ts')
  const store = await connectBookStore(url)
  const draft = draftWithSource('nav-film', false)
  draft.scenes = draft.scenes.map((s, i) => ({ ...s, from: i ? 21 : 0, to: i ? 60 : 21 }))
  draft.locked = { ...draft.locked!, frames: 60, duration: 2 }
  const film = {
    ...draft.exports[0]!,
    filmVersionId: asset.versionId,
    sha256: asset.sha256,
    width: 320,
    height: 568,
    frames: 60,
    duration: 2,
  }
  draft.exports = [film]
  try {
    await store.saveStudio({ workspaceId, ownerNamespace, workbench: 'cy' }, bookId, 0, {
      ...emptyStudioState(),
      drafts: [draft],
    })
  } finally {
    await store.disconnect()
  }
  return {
    ...handoffPayloadOf({
      kind: 'book-draft',
      sourceId: film.id,
      sourceVersion: film.revision,
      sourceTitle: '图书口播',
      asset: { id: asset.assetId },
      version: asset,
      bookId,
      subtitles: [
        { fromFrame: 0, toFrame: 21, text: '序章' },
        { fromFrame: 21, toFrame: 60, text: '第二章' },
      ],
    }),
    fps: 30,
    frameCount: 60,
  }
}
