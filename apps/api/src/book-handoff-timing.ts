import type { StudioDraft, StudioExport } from './books/studio.js'

export function bookTiming(draft: StudioDraft, exported: StudioExport) {
  // Follow mode can retain the previous film's rhythm. Only use the actual rendered draft.
  if (draft.revision !== exported.revision || !draft.scenes.length) return {}
  const ends = draft.scenes.map((scene) => scene.to)
  if (
    ends.at(-1) !== exported.frames ||
    !draft.scenes.every(
      (s, i) => Number.isSafeInteger(s.to) && s.from === (i === 0 ? 0 : ends[i - 1]) && s.to > s.from,
    )
  )
    throw new Error('图书分镜时间与成片不一致')
  return { bookShotEnds: ends }
}
