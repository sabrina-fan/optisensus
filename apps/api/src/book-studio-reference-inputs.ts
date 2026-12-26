import type { LayoutInputs, Part } from './books/studio-gallery.js'
import type { BookStudioRuntime, ServiceScope, LoadedStudio } from './book-studio-runtime.js'
import type { StudioDraft } from './books/studio.js'
import type { verifyBookReferences } from './book-studio-reference-access.js'
import { referenceFrames } from './book-studio-reference-media.js'
import { replaceDraftState } from './book-studio-draft-rules.js'
import { BookError } from './books/errors.js'

type Sources = Awaited<ReturnType<typeof verifyBookReferences>>
export async function prepareInputs(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draft: StudioDraft,
  request: { binding: string; sources: Sources },
) {
  const { binding, sources } = request
  if (draft.layoutInputs) {
    if (draft.layoutInputs.binding !== binding)
      throw new BookError('BOOK_AI_FAILED', '排版账号或模型版本已变化，请重新保存参考后生成。')
    return { loaded, inputs: draft.layoutInputs }
  }
  const video =
    sources.link && draft.referenceVideo
      ? await referenceFrames(runtime, scope, draft.referenceVideo.projectId, sources.link)
      : null
  const previews = []
  for (const f of sources.files) {
    if (f.kind !== 'preview') continue
    const { parts } = await referenceFrames(runtime, scope, f.projectId, f.asset, f.entryId)
    previews.push({ id: f.entryId, parts })
  }
  const inputs: LayoutInputs = { binding, video, previews }
  const state = replaceDraftState(loaded.state, runtime.draftIndex(loaded.state, draft.id), {
    ...draft,
    layoutInputs: inputs,
  })
  // 首次提交之前持久化版本。并发生成只有成功保存该组版本的请求可以提交。
  const saved = await runtime.save(await runtime.database.store(), scope, loaded, state, new Date())
  return { loaded: saved, inputs }
}
function unavailable(): never {
  throw new BookError('BOOK_STYLE_INVALID', '视觉输入图片版本已失效或无读取权限，请重新保存参考。')
}
export async function verifyImages(runtime: BookStudioRuntime, scope: ServiceScope, parts: Part[]) {
  let size = 0
  let count = 0
  for (const part of parts) {
    if (part.type !== 'image_asset') continue
    const v = await verifiedSample(runtime, scope, part.sample)
    size += v.byteSize
    if (++count > 8 || size > 8 * 1024 * 1024)
      throw new BookError('BOOK_STYLE_INVALID', '单次视觉分析最多 8 张图，合计不超过 8 MiB，请减少附件。')
  }
}
async function verifiedSample(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  sample: import('./books/studio-gallery.js').ImageSample,
) {
  const { assetVersionId, digest, mediaType } = sample
  if (!/^av_[A-Za-z0-9_-]{1,125}$/u.test(assetVersionId) || !/^[a-f0-9]{64}$/u.test(digest)) unavailable()
  const v = await runtime.platform.getVersion(runtime.callerOf(scope), assetVersionId).catch(unavailable)
  if (
    v.versionId !== assetVersionId ||
    v.status !== 'ready' ||
    v.sha256 !== digest ||
    v.contentType !== mediaType ||
    v.byteSize < 1
  )
    unavailable()
  return v
}
