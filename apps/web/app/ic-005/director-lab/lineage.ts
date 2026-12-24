import type { LabNode } from './model.ts'

export type CaptureLineage = {
  captureId: string
  sourceNodeId: string
  directorRevision: number
  directorSchema: string
  directorVersion: number
  cameraId: string
  cameraName: string
  cameraIndex: number
  cameraAspectRatio: string
  width: number
  height: number
  bytes: number
  sha256: string
  mediaKey: string
  title: string
  dataUrl: string
  assetReferenceId: string
  sourceAssetText: string
  summary: string
}

function textField(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function sourceAssetText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  const parts: string[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const name = textField(record, 'name')
    const version = numberField(record, 'version')
    if (name.length > 0) parts.push(`${name} v${version}`)
  }
  return parts.join('、')
}

function referenceId(value: unknown): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ''
  return textField(value as Record<string, unknown>, 'referenceId')
}

export function readCaptureLineage(node: LabNode): CaptureLineage | null {
  if (node.type !== 'image' || node.metadata.derivedKind !== 'director-capture') return null
  const metadata = node.metadata
  const dataUrl = textField(metadata, 'dataUrl')
  const sourceNodeId = textField(metadata, 'sourceNodeId')
  if (!dataUrl.startsWith('data:image/png;base64,') || sourceNodeId.length === 0) return null
  const assets = sourceAssetText(metadata.sourceAssets)
  const cameraName = textField(metadata, 'cameraName')
  const cameraIndex = numberField(metadata, 'cameraIndex')
  const directorRevision = numberField(metadata, 'sourceDirectorRevision')
  const assetReferenceId = referenceId(metadata.assetReference)
  const summaryParts = [
    `来源:${sourceNodeId}`,
    `导演台 v${directorRevision}`,
    `${cameraName}（机位 ${cameraIndex}）`,
    `素材 ${assets.length > 0 ? assets : '无'}`,
  ]
  if (assetReferenceId.length > 0) summaryParts.push(`ref:${assetReferenceId}`)
  return {
    captureId: textField(metadata, 'captureId'),
    sourceNodeId,
    directorRevision,
    directorSchema: textField(metadata, 'sourceDirectorSchema'),
    directorVersion: numberField(metadata, 'sourceDirectorVersion'),
    cameraId: textField(metadata, 'cameraId'),
    cameraName,
    cameraIndex,
    cameraAspectRatio: textField(metadata, 'cameraAspectRatio'),
    width: numberField(metadata, 'naturalWidth'),
    height: numberField(metadata, 'naturalHeight'),
    bytes: numberField(metadata, 'bytes'),
    sha256: textField(metadata, 'sha256'),
    mediaKey: textField(metadata, 'storageKey'),
    title: node.title,
    dataUrl,
    assetReferenceId,
    sourceAssetText: assets,
    summary: summaryParts.join(' · '),
  }
}
