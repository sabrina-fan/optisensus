import { createHash } from 'node:crypto'
import { editorAssetKey } from '../editor/timeline.ts'
import type { EditorAssetRef, EditorSnapshot } from '../editor/types.ts'
import { buildSubtitleSrt } from './srt.ts'
import type { ProjectPackageMetadata, ProjectPackageSnapshot, SnapshotAsset } from './types.ts'
import { buildProjectZip, readProjectZip, safeZipName, type ProjectZipInput } from './zip.ts'

type PackageAsset = {
  key: string
  asset: EditorAssetRef
  role: 'source' | 'replacement'
  path: string
  fileName: string
  bytes: Buffer
}

type ManifestAsset = {
  assetId: string
  versionId: string
  roles: PackageAsset['role'][]
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
  relativePath: string
}

export type ProjectPackageInput = {
  snapshot: EditorSnapshot
  metadata: ProjectPackageMetadata
  assets: ReadonlyMap<string, Buffer>
}

const MANIFEST_PATH = 'project/project.json'
const CAPTIONS_PATH = 'project/captions.srt'

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function machinePath(value: string): boolean {
  return value.startsWith('/') || value.includes('\\') || /^[A-Za-z]:/u.test(value)
}

function portableFileName(asset: EditorAssetRef, value = asset.fileName): string {
  const raw = value.split(/[\\/]/u).at(-1) ?? ''
  const cleaned = raw
    .replace(/[^A-Za-z0-9._-]+/gu, '_')
    .replace(/_+/gu, '_')
    .slice(0, 80)
  if (safeZipName(cleaned)) return cleaned
  return asset.kind === 'image' ? 'image.png' : 'video.mp4'
}

function hasKey(assets: ReadonlyMap<string, Buffer>, key: string): boolean {
  return assets.has(key)
}

function requiredBytes(
  snapshot: EditorSnapshot,
  assets: ReadonlyMap<string, Buffer>,
  ref: EditorAssetRef,
): Buffer {
  const key = editorAssetKey(ref.assetId, ref.versionId)
  const bytes = assets.get(key)
  if (!bytes || bytes.length !== ref.byteSize || sha256(bytes) !== ref.sha256) {
    throw new Error('工程资产字节与快照不一致')
  }
  return bytes
}

function collectAssets(input: ProjectPackageInput): PackageAsset[] {
  const { snapshot, assets } = input
  const source = snapshot.source.asset
  const collected = new Map<string, PackageAsset>()
  const sourceKey = editorAssetKey(source.assetId, source.versionId)
  const sourceFileName = portableFileName(source)
  collected.set(sourceKey, {
    key: sourceKey,
    asset: source,
    role: 'source',
    path: `assets/source/${sourceFileName}`,
    fileName: sourceFileName,
    bytes: requiredBytes(snapshot, assets, source),
  })
  for (const [index, replacement] of snapshot.replacements.entries()) {
    const ref = replacement.asset
    const key = editorAssetKey(ref.assetId, ref.versionId)
    if (collected.has(key)) continue
    if (!hasKey(assets, key)) throw new Error('缺失替换素材')
    const fileName = portableFileName(ref)
    collected.set(key, {
      key,
      asset: ref,
      role: 'replacement',
      path: `assets/replacements/replacement-${index + 1}-${fileName}`,
      fileName,
      bytes: requiredBytes(snapshot, assets, ref),
    })
  }
  return [...collected.values()]
}

function manifestAssetOf(entry: PackageAsset): ManifestAsset {
  return {
    assetId: entry.asset.assetId,
    versionId: entry.asset.versionId,
    roles: [entry.role],
    fileName: entry.fileName,
    contentType: entry.asset.contentType,
    sha256: entry.asset.sha256,
    byteSize: entry.asset.byteSize,
    relativePath: entry.path,
  }
}

function withPath(entry: PackageAsset): SnapshotAsset {
  return {
    ...entry.asset,
    fileName: entry.fileName,
    name: machinePath(entry.asset.name) ? portableFileName(entry.asset, entry.asset.name) : entry.asset.name,
    relativePath: entry.path,
  }
}

function snapshotWithPaths(
  snapshot: EditorSnapshot,
  byKey: ReadonlyMap<string, PackageAsset>,
): ProjectPackageSnapshot {
  const source = byKey.get(editorAssetKey(snapshot.source.asset.assetId, snapshot.source.asset.versionId))!
  return {
    ...snapshot,
    source: { ...snapshot.source, asset: withPath(source) },
    audio: { ...snapshot.audio, fileName: source.fileName, relativePath: source.path },
    replacements: snapshot.replacements.map((replacement) => ({
      ...replacement,
      asset: withPath(byKey.get(editorAssetKey(replacement.asset.assetId, replacement.asset.versionId))!),
    })),
    subtitles: snapshot.subtitles,
  }
}

function manifestOf(input: ProjectPackageInput, collected: readonly PackageAsset[]): Record<string, unknown> {
  const byKey = new Map(collected.map((entry) => [entry.key, entry]))
  const snapshot = snapshotWithPaths(input.snapshot, byKey)
  return {
    format: 'optisensus.editor-project',
    formatVersion: 1,
    editable: true,
    project: {
      revision: input.metadata.revision,
      exportId: input.metadata.exportId,
      exportedAt: input.metadata.exportedAt,
    },
    ...(input.metadata.sourceTask === undefined ? {} : { sourceTask: input.metadata.sourceTask }),
    snapshot,
    assets: collected.map(manifestAssetOf),
  }
}

function zipEntriesOf(
  manifest: Record<string, unknown>,
  collected: readonly PackageAsset[],
  snapshot: EditorSnapshot,
): ProjectZipInput[] {
  const entries: ProjectZipInput[] = [
    {
      name: MANIFEST_PATH,
      data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
      compress: true,
    },
    {
      name: CAPTIONS_PATH,
      data: buildSubtitleSrt(snapshot),
      compress: true,
    },
  ]
  for (const entry of collected) {
    entries.push({ name: `project/${entry.path}`, data: entry.bytes, compress: false })
  }
  return entries
}

type PackageManifestView = {
  format?: unknown
  assets?: unknown
  snapshot?: { source?: { asset?: { relativePath?: unknown } } }
}

function manifestOfPackage(members: Map<string, Buffer>): PackageManifestView {
  const manifestBytes = members.get(MANIFEST_PATH)
  if (!manifestBytes || !members.has(CAPTIONS_PATH)) throw new Error('工程包缺少核心文件')
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as PackageManifestView
  if (manifest.format !== 'optisensus.editor-project' || !Array.isArray(manifest.assets)) {
    throw new Error('工程清单格式无效')
  }
  return manifest
}

function verifyManifestAsset(members: Map<string, Buffer>, asset: ManifestAsset): void {
  if (typeof asset.relativePath !== 'string') throw new Error('工程清单素材路径无效')
  if (!asset.relativePath.startsWith('assets/')) throw new Error('工程清单素材路径无效')
  if (!safeZipName(`project/${asset.relativePath}`)) throw new Error('工程清单素材路径无效')
  const bytes = members.get(`project/${asset.relativePath}`)
  if (!bytes) throw new Error('工程包素材与清单不一致')
  if (bytes.length !== asset.byteSize) throw new Error('工程包素材与清单不一致')
  if (sha256(bytes) !== asset.sha256) throw new Error('工程包素材与清单不一致')
}

function verifyPackage(zip: Buffer, expected: readonly PackageAsset[]): void {
  const members = readProjectZip(zip)
  const manifest = manifestOfPackage(members)
  const assets = manifest.assets as ManifestAsset[]
  for (const asset of assets) verifyManifestAsset(members, asset)
  if (assets.length !== expected.length) throw new Error('工程包素材数量不一致')
  if (manifest.snapshot?.source?.asset?.relativePath !== assets[0]?.relativePath) {
    throw new Error('工程源素材引用无效')
  }
}

export function buildProjectPackage(input: ProjectPackageInput): Buffer {
  const collected = collectAssets(input)
  const manifest = manifestOf(input, collected)
  const zip = buildProjectZip(zipEntriesOf(manifest, collected, input.snapshot))
  verifyPackage(zip, collected)
  return zip
}
