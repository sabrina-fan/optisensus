import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'
import type { Material } from './books/studio-reference.js'
import { BookError } from './books/errors.js'
import { parseImageInfo } from './frame-image-info.js'
import type { verifyBookReferences } from './book-studio-reference-access.js'
import type { LayoutInputs } from './books/studio-gallery.js'
import { sha256Hex } from './book-http-support.js'

type Verified = Awaited<ReturnType<typeof verifyBookReferences>>
function unreadable(): never {
  throw new BookError('BOOK_STYLE_INVALID', '风格附件无法读取或内容已变化，请重新选择。')
}
async function read(runtime: BookStudioRuntime, scope: ServiceScope, file: Verified['files'][number]) {
  const bytes = await runtime.platform
    .downloadTransfer(runtime.callerOf(scope), file.versionId, file.asset.byteSize)
    .catch(unreadable)
  if (bytes.length !== file.asset.byteSize || sha256Hex(bytes) !== file.asset.sha256) unreadable()
  return bytes
}
function text(bytes: Buffer) {
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (!value.trim() || value.includes('\0')) unreadable()
    return value
  } catch {
    unreadable()
  }
}
export async function styleMaterials(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  { styles, files }: Verified,
  inputs: LayoutInputs,
) {
  const result: Material[] = []
  for (const { id, name, note, family } of styles) {
    const style: Material = { id, name, note, family }
    for (const f of files.filter((f) => f.entryId === id)) {
      if (f.kind === 'preview') {
        const preview = inputs.previews.find((item) => item.id === id)
        if (!preview) unreadable()
        style.images = preview.parts
        continue
      }
      const bytes = await read(runtime, scope, f)
      if (f.kind === 'poster') {
        const image = parseImageInfo(bytes)
        if (!image.ok || 'image/' + image.info.format !== f.asset.contentType) unreadable()
        await runtime.renderer.resizeReference(bytes, 400, image.info.format).catch(unreadable)
        style.images = [
          {
            type: 'image_asset',
            sample: { assetVersionId: f.versionId, digest: f.asset.sha256, mediaType: f.asset.contentType },
          },
        ]
      } else style[f.kind] = text(bytes)
    }
    result.push(style)
  }
  return result
}
