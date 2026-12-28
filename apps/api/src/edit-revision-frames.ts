import { MAX_FRAME_ATTACHMENTS } from './frame-attachments.js'
import { annotationForFlow } from './edit-revision/annotations.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type { EditAnnotationRecord, EditAnnotationAttachment } from './edit-revision/types.js'
import type { ModelCapabilityView } from './mp-005-views.js'
import type { AuthorizedSample } from './mp-005-sample.js'

type FrameImage = { type: 'image_asset'; sample: AuthorizedSample }
export type PatchFrames = { positions: number[]; images: FrameImage[] }

export function supportsPatchFrames(profile: ModelCapabilityView): boolean {
  return (
    profile.available &&
    profile.provider === 'bailian' &&
    profile.capabilities.includes('vision.analyze') &&
    profile.capabilities.includes('text.generate')
  )
}

export async function resolvePatchFrames(
  resolveImage: (attachment: EditAnnotationAttachment) => Promise<FrameImage | null>,
  flowVersion: number,
  records: readonly EditAnnotationRecord[],
): Promise<PatchFrames> {
  const positions: number[] = []
  const images: FrameImage[] = []
  const attachments = records.flatMap((record) => annotationForFlow(record, flowVersion).attachments)
  let bytes = 0
  for (const [index, att] of attachments.entries()) {
    if (att.isHistorical || att.kind === 'static') continue
    bytes += att.byteSize
    if (images.length >= MAX_FRAME_ATTACHMENTS || bytes > 8 * 1024 * 1024) {
      throw new EditRevisionError(
        'EDIT_REVISION_ATTACHMENT_LIMIT',
        '每次改片最多发送 3 张当前画面，合计不超过 8 MiB',
      )
    }
    const image = await resolveImage(att)
    if (!image) throw new EditRevisionError('EDIT_REVISION_STALE', '画面已变更，请重新选择批注')
    images.push(image)
    positions.push(index + 1)
  }
  if (!images.length) throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '请选择当前版本的画面')
  return { positions, images }
}
