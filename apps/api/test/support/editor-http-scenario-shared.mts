import type { FlowContext } from './identity-http-fixtures.mts'
import type { EditorAssetUpload, EditorGroup } from './editor-http-flow.mts'

export type UploadedEditorSource = EditorAssetUpload
export type UploadedEditorImage = EditorAssetUpload

export type EditorScenarioSetup = {
  ctx: FlowContext
  target: EditorGroup
  source: UploadedEditorSource
  image: UploadedEditorImage
  initialAudio: {
    trackId: string
    source: string
    assetId: string
    versionId: string
    fileName: string
    preserved: boolean
  }
  initialSubtitleId: string
}

export function replacementOf(
  image: { asset: { id: string }; version: { versionId: string } },
  fromFrame: number,
  toFrame: number,
): { fromFrame: number; toFrame: number; assetId: string; versionId: string } {
  return { fromFrame, toFrame, assetId: image.asset.id, versionId: image.version.versionId }
}
