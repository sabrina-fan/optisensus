import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'
import type { StudioDraft } from './books/studio.js'
import { BookError } from './books/errors.js'
import { bookGallery } from './book-studio-gallery.js'

function unavailable(): never {
  throw new BookError('INVALID_BOOK_INPUT', '参考素材已失效或不属于当前项目，请重新选择。')
}

export async function currentVideo(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  ref: NonNullable<StudioDraft['referenceVideo']>,
) {
  const link = await currentAsset(runtime, scope, ref)
  if (!link.contentType.startsWith('video/')) unavailable()
  return link
}
async function project(runtime: BookStudioRuntime, scope: ServiceScope, ref: { projectId: string }) {
  const access = await runtime.access.store()
  if (!(await access.projectFor(scope.workspaceId, scope.workbench, scope.ownerNamespace, ref.projectId)))
    unavailable()
}
async function currentAsset(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  ref: NonNullable<StudioDraft['referenceVideo']>,
) {
  await project(runtime, scope, ref)
  const store = await runtime.assets.store()
  const { workspaceId, ownerNamespace } = scope
  const asset = await store.assetById(ref.assetId, workspaceId, ownerNamespace)
  if (!asset || asset.projectId !== ref.projectId || asset.status !== 'active') unavailable()
  const link = await store.versionLinkByPlatformId(ref.versionId, workspaceId, ownerNamespace)
  if (!link || link.assetId !== ref.assetId || asset.currentVersionLinkId !== link.id) unavailable()
  await verifyVersion(runtime, scope, ref, link)
  return link
}
async function verifyVersion(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  ref: NonNullable<StudioDraft['referenceVideo']>,
  link: import('./asset-records.js').VersionLinkRecord,
) {
  const store = await runtime.assets.store()
  const { workspaceId, ownerNamespace } = scope
  const binding = await store.referenceFor(ref.projectId, ref.assetId, workspaceId, ownerNamespace)
  // 项目素材引用可以保留旧版。此处只允许资产当前版本，另外检查项目引用是否已释放。
  if (!binding || binding.state !== 'active') unavailable()
  const version = await Promise.resolve(
    runtime.platform.getVersion(runtime.callerOf(scope), ref.versionId),
  ).catch(unavailable)
  if (
    version.versionId !== ref.versionId ||
    version.status !== 'ready' ||
    version.sha256 !== link.sha256 ||
    version.byteSize !== link.byteSize ||
    version.contentType !== link.contentType
  )
    unavailable()
}

export async function verifyBookReferences(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  draft: StudioDraft,
) {
  const link = draft.referenceVideo ? await currentVideo(runtime, scope, draft.referenceVideo) : null
  const g = draft.gallery
  if (g) {
    await project(runtime, scope, g)
    checkImageCount(g)
  }
  const { styles, summary } = await bookGallery(runtime, scope, draft)
  const files = []
  for (const file of g?.files ?? []) {
    const style = styles.find((s) => s.id === file.entryId)
    if (!style || (file.kind === 'preview' && !style.canPreview))
      throw new BookError('BOOK_STYLE_INVALID', '附件不属于已选风格或样片未授权。')
    const asset = await currentAsset(runtime, scope, { ...file, projectId: g!.projectId })
    checkFile(file.kind, asset)
    files.push({ ...file, asset, projectId: g!.projectId })
    summary.labels.push(asset.fileName + ' v' + String(asset.versionNumber))
  }
  const size = files.filter((f) => f.kind === 'poster').reduce((n, f) => n + f.asset.byteSize, 0)
  if (size > 8388608) throw new BookError('BOOK_STYLE_INVALID', '图鉴海报总大小超过 8 MiB，请减少附件。')
  return { link, styles, summary, files }
}
function checkFile(kind: string, asset: import('./asset-records.js').VersionLinkRecord) {
  const { contentType, byteSize } = asset
  if (kind === 'preview' && contentType.startsWith('video/')) return
  if (
    kind === 'poster' &&
    ['image/jpeg', 'image/png', 'image/webp'].includes(contentType) &&
    byteSize <= 8388608
  )
    return
  if (
    (kind === 'guide' || kind === 'source') &&
    ['text/plain', 'text/markdown', 'application/json'].includes(contentType) &&
    byteSize <= 1048576
  )
    return
  throw new BookError(
    'BOOK_STYLE_INVALID',
    '请选择视频、8 MB 内的 JPEG、PNG、WebP 海报或 1 MB 内的 UTF-8 纯文本。',
  )
}
function checkImageCount(g: NonNullable<StudioDraft['gallery']>) {
  const count = g.files.reduce(
    (total, f) => total + (f.kind === 'preview' ? 6 : Number(f.kind === 'poster')),
    0,
  )
  if (count > 8)
    throw new BookError('BOOK_STYLE_INVALID', '图鉴融合最多 8 张图，样片占 6 张，海报占 1 张，请减少附件。')
}
