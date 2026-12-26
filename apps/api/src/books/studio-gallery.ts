type Selection =
  | { kind: 'template'; templateId: string; version: number }
  | { kind: 'task'; taskId: string; itemKey: string }
  | { kind: 'history'; clipId: string; version: number }
  | { kind: 'reference'; entryId: string }
type FileLink = {
  entryId: string
  kind: 'source' | 'guide' | 'preview' | 'poster'
  assetId: string
  versionId: string
}
export type BookGallery = { projectId: string; selection: Selection | null; files: FileLink[] }
export type GallerySummary = {
  labels: string[]
  styles: { id: string; name: string; canPreview: boolean }[]
  snapshotHash?: string
}
export type ImageSample = { assetVersionId: string; digest: string; mediaType: string }
export type Part = { type: 'text'; text: string } | { type: 'image_asset'; sample: ImageSample }
export type LayoutInputs = {
  binding: string
  video: { times: number[]; parts: Part[] } | null
  previews: { id: string; parts: Part[] }[]
}
