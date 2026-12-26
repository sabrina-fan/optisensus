import { styleMaterials } from './book-studio-reference-styles.js'
import { sha256Hex } from './book-http-support.js'
import { replaceDraftState } from './book-studio-draft-rules.js'
import type { BookStudioRuntime, ServiceScope, LoadedStudio } from './book-studio-runtime.js'
import type { StudioDraft, StudioScene } from './books/studio.js'
import { planBookVisuals } from './books/studio-reference.js'
import { verifyBookReferences } from './book-studio-reference-access.js'
import { layoutCompletion, TerminalLayoutFailure } from './book-studio-reference-model.js'
import { prepareInputs, verifyImages } from './book-studio-reference-inputs.js'
import { BookError } from './books/errors.js'
import { ReferenceError } from './reference-proposals/errors.js'

export async function visualLayout(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draft: StudioDraft,
  scenes: StudioScene[],
) {
  if (!draft.referenceVideo && !draft.styleIds.length && !draft.gallery) return { loaded, design: null }
  const verified = await verifyBookReferences(runtime, scope, draft)

  const book = loaded.detail.book
  const { complete: call, binding } = await layoutCompletion(runtime, scope, book.id, draft)
  let step = ''
  const complete: typeof call = (system, content) => {
    step = sha256Hex(Buffer.from(system))
    return call(system, content)
  }
  try {
    const prepared = await prepareInputs(runtime, scope, loaded, draft, { binding, sources: verified })
    loaded = prepared.loaded
    draft = loaded.state.drafts[runtime.draftIndex(loaded.state, draft.id)]!
    const { video } = prepared.inputs
    const styles = await styleMaterials(runtime, scope, verified, prepared.inputs)
    if (video) await verifyImages(runtime, scope, video.parts)
    await verifyImages(
      runtime,
      scope,
      styles.flatMap((s) => s.images ?? []),
    )
    const design = await planBookVisuals({
      complete,
      book: book.title,
      scenes,
      video,
      styles: async () => styles,
    })
    return { design, loaded }
  } catch (error) {
    if (retryableOutput(error)) await recordRetry(runtime, scope, loaded, draft, step)
    if (error instanceof ReferenceError)
      throw new BookError('BOOK_RENDER_FAILED', '参考视频探测或取帧失败，请检查素材版本和可用状态。')
    throw error
  }
}

function retryableOutput(error: unknown) {
  return (
    error instanceof TerminalLayoutFailure ||
    (error instanceof BookError && error.code === 'BOOK_AI_INVALID_OUTPUT')
  )
}
async function recordRetry(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draft: StudioDraft,
  step: string,
) {
  const attempts = draft.layoutAttempts ?? {}
  const updated = { ...draft, layoutAttempts: { ...attempts, [step]: (attempts[step] ?? 0) + 1 } }
  const state = replaceDraftState(loaded.state, runtime.draftIndex(loaded.state, draft.id), updated)
  await runtime.save(await runtime.database.store(), scope, loaded, state, new Date())
}
