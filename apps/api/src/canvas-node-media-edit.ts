import { CanvasError } from './canvas/errors.ts'
import type { CanvasMediaSummary } from './canvas/types.ts'

export type BoundMedia = {
  ref: { assetId: string; versionId: string; versionLinkId: string; referenceId: string }
  media: CanvasMediaSummary
}

export function mediaFields({ ref, media }: BoundMedia) {
  const { storageKey, mimeType, bytes, sha256 } = media
  if (!sha256) throw new CanvasError('INVALID_CANVAS_INPUT', '缺少素材摘要')
  return { storageKey, mimeType, bytes, sha256, assetReference: ref }
}
