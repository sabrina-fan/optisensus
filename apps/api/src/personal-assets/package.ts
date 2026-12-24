import { sha256Hex } from './canonical.js'
import { PersonalAssetError } from './errors.js'
import {
  parseContentType,
  parseDimension,
  parseKind,
  parseMetadata,
  parseOptionalString,
  parsePackageFile,
  parseTags,
  parseTextContent,
  parseTitle,
  recordOf,
} from './policy.js'
import type { PersonalAssetKind, PersonalAssetPackageFile, PersonalAssetRecord } from './types.js'
import { MAX_PACKAGE_FILES, readZipEntries, writeZipEntries } from './zip.js'

export type ParsedPackageEntry = {
  kind: PersonalAssetKind
  title: string
  content: string | null
  storageKey: string | null
  fileName: string | null
  contentType: string | null
  width: number | null
  height: number | null
  durationMs: number | null
  tags: string[]
  category: string | null
  source: string | null
  metadata: Record<string, unknown> | null
}

export type ParsedAssetPackage = {
  archiveSha256: string
  files: PersonalAssetPackageFile[]
  entries: ParsedPackageEntry[]
  fileBytes: Map<string, Buffer>
}

type PackageManifest = {
  app?: unknown
  version?: unknown
  assets?: unknown
  files?: unknown
}

function packageInvalid(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_PACKAGE_INVALID')
}

function parseManifestJson(raw: Buffer): PackageManifest | undefined {
  try {
    return recordOf(JSON.parse(raw.toString('utf8'))) as PackageManifest | undefined
  } catch {
    packageInvalid()
  }
}

function isManifestHeader(manifest: PackageManifest | undefined): boolean {
  return manifest?.app === 'infinite-canvas' && manifest.version === 1
}

function hasManifestAssets(manifest: PackageManifest | undefined): boolean {
  return (
    Array.isArray(manifest?.assets) &&
    manifest.assets.length > 0 &&
    manifest.assets.length <= MAX_PACKAGE_FILES
  )
}

function hasManifestFiles(manifest: PackageManifest | undefined): boolean {
  return Array.isArray(manifest?.files) && manifest.files.length <= MAX_PACKAGE_FILES
}

function parseManifestFiles(manifest: PackageManifest): PersonalAssetPackageFile[] {
  try {
    return (manifest.files as unknown[]).map(parsePackageFile)
  } catch (error) {
    if (error instanceof PersonalAssetError) packageInvalid()
    throw error
  }
}

function assertManifestMembers(
  files: readonly PersonalAssetPackageFile[],
  members: ReadonlyMap<string, Buffer>,
): void {
  const keys = new Set<string>()
  const paths = new Set<string>()
  for (const file of files) {
    if (keys.has(file.storageKey) || paths.has(file.path)) packageInvalid()
    keys.add(file.storageKey)
    paths.add(file.path)
  }
  for (const name of members.keys()) {
    if (name !== 'assets.json' && !paths.has(name)) packageInvalid()
  }
}

function parseManifest(members: Map<string, Buffer>): {
  manifest: PackageManifest
  files: PersonalAssetPackageFile[]
} {
  const raw = members.get('assets.json')
  if (!raw) packageInvalid()
  const manifest = parseManifestJson(raw)
  if (!isManifestHeader(manifest) || !hasManifestAssets(manifest) || !hasManifestFiles(manifest)) {
    packageInvalid()
  }
  const valid = manifest as PackageManifest
  const files = parseManifestFiles(valid)
  assertManifestMembers(files, members)
  return { manifest: valid, files }
}

function validateMemberFiles(
  members: Map<string, Buffer>,
  files: PersonalAssetPackageFile[],
): Map<string, Buffer> {
  const bytesByKey = new Map<string, Buffer>()
  for (const file of files) {
    const bytes = members.get(file.path)
    if (!bytes || bytes.length !== file.bytes) packageInvalid()
    bytesByKey.set(file.storageKey, bytes)
  }
  return bytesByKey
}

type EntryCommon = Pick<ParsedPackageEntry, 'kind' | 'title' | 'tags' | 'category' | 'source' | 'metadata'>

function commonOf(asset: Record<string, unknown>): EntryCommon {
  return {
    kind: parseKind(asset.kind),
    title: parseTitle(asset.title),
    tags: parseTags(asset.tags),
    category: parseOptionalString(asset.category, 60),
    source: parseOptionalString(asset.source, 120),
    metadata: parseMetadata(asset.metadata),
  }
}

function textEntryOf(common: EntryCommon, data: Record<string, unknown>): ParsedPackageEntry {
  return {
    ...common,
    content: parseTextContent(data.content),
    storageKey: null,
    fileName: null,
    contentType: null,
    width: null,
    height: null,
    durationMs: null,
  }
}

function fileNameOf(data: Record<string, unknown>, path: string): string {
  if (typeof data.fileName === 'string' && data.fileName.trim().length > 0) {
    return parseTitle(data.fileName)
  }
  return path.split('/').at(-1) ?? 'asset.bin'
}

function mediaEntryOf(
  common: EntryCommon,
  data: Record<string, unknown>,
  filesByKey: Map<string, PersonalAssetPackageFile>,
  bytesByKey: Map<string, Buffer>,
): ParsedPackageEntry {
  const storageKey = data.storageKey
  if (typeof storageKey !== 'string' || !bytesByKey.has(storageKey)) packageInvalid()
  const file = filesByKey.get(storageKey)
  if (!file) packageInvalid()
  const bytes = bytesByKey.get(storageKey)!
  if (data.bytes !== undefined && data.bytes !== bytes.length) packageInvalid()
  const contentType = data.mimeType === undefined ? file.mimeType : parseContentType(data.mimeType)
  return {
    ...common,
    content: null,
    storageKey,
    fileName: fileNameOf(data, file.path),
    contentType,
    width: parseDimension(data.width),
    height: parseDimension(data.height),
    durationMs: parseDimension(data.durationMs, 24 * 60 * 60 * 1000),
  }
}

function entryOfAsset(
  raw: unknown,
  filesByKey: Map<string, PersonalAssetPackageFile>,
  bytesByKey: Map<string, Buffer>,
): ParsedPackageEntry {
  const asset = recordOf(raw)
  const data = recordOf(asset?.data)
  if (!asset || !data) packageInvalid()
  const common = commonOf(asset)
  return common.kind === 'text'
    ? textEntryOf(common, data)
    : mediaEntryOf(common, data, filesByKey, bytesByKey)
}

export function parseAssetPackage(archive: Buffer, declaredSha256?: string): ParsedAssetPackage {
  const archiveSha256 = sha256Hex(archive)
  if (declaredSha256 !== undefined && declaredSha256 !== archiveSha256) packageInvalid()
  const members = readZipEntries(archive)
  const { manifest, files } = parseManifest(members)
  const bytesByKey = validateMemberFiles(members, files)
  const filesByKey = new Map(files.map((file) => [file.storageKey, file]))
  const assets = manifest.assets as unknown[]
  const entries = assets.map((asset) => entryOfAsset(asset, filesByKey, bytesByKey))
  return { archiveSha256, files, entries, fileBytes: bytesByKey }
}

const MIME_EXTENSIONS: ReadonlyArray<readonly [string, string]> = [
  ['png', 'png'],
  ['jpeg', 'jpg'],
  ['jpg', 'jpg'],
  ['webp', 'webp'],
  ['gif', 'gif'],
  ['mp4', 'mp4'],
  ['webm', 'webm'],
  ['mpeg', 'mp3'],
  ['mp3', 'mp3'],
  ['wav', 'wav'],
]

function extensionFor(mimeType: string, kind: PersonalAssetKind): string {
  const match = MIME_EXTENSIONS.find(([token]) => mimeType.includes(token))
  if (match) return match[1]
  return kind === 'image' ? 'png' : 'bin'
}

function safeStorageName(storageKey: string): string {
  return storageKey.replace(/[\\/:*?"<>|]/gu, '_')
}

function storageKeyFor(entry: PersonalAssetRecord, assetVersionId: string): string {
  return `${entry.kind === 'image' ? 'image' : 'server'}:${assetVersionId}`
}

type ExportFilePlan = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  assetVersionId: string
  sha256: string
}

function planFile(entry: PersonalAssetRecord, bytes: Buffer, assetVersionId: string): ExportFilePlan {
  const file = entry.file!
  const storageKey = storageKeyFor(entry, assetVersionId)
  const path = `files/${safeStorageName(storageKey)}.${extensionFor(file.contentType, entry.kind)}`
  return {
    storageKey,
    path,
    mimeType: file.contentType,
    bytes: bytes.length,
    assetVersionId,
    sha256: sha256Hex(bytes),
  }
}

function exportAssetJson(entry: PersonalAssetRecord, storageKey: string | null): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    coverUrl: '',
    tags: entry.tags,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  }
  if (entry.category !== null) base.category = entry.category
  if (entry.source !== null) base.source = entry.source
  if (entry.metadata !== null) base.metadata = entry.metadata
  if (entry.kind === 'text') {
    base.data = { content: entry.content ?? '' }
    return base
  }
  const file = entry.file!
  const data: Record<string, unknown> = {
    assetVersionId: file.assetVersionId,
    storageKey,
    fileName: file.fileName,
    bytes: file.byteSize,
    mimeType: file.contentType,
  }
  if (file.width !== null) data.width = file.width
  if (file.height !== null) data.height = file.height
  if (file.durationMs !== null) data.durationMs = file.durationMs
  if (entry.kind === 'image') data.dataUrl = ''
  else data.url = ''
  base.data = data
  return base
}

export type BuiltAssetPackage = {
  fileName: string
  mimeType: string
  zip: Buffer
  byteSize: number
  sha256: string
  assets: Record<string, unknown>[]
  files: Array<PersonalAssetPackageFile & { sha256: string }>
}

export function buildAssetPackage(
  entries: readonly PersonalAssetRecord[],
  fetched: ReadonlyMap<string, Buffer>,
  exportedAt: Date,
): BuiltAssetPackage {
  const plans = new Map<string, ExportFilePlan>()
  const storageByEntry = new Map<string, string | null>()
  for (const entry of entries) {
    if (entry.kind === 'text') {
      storageByEntry.set(entry.id, null)
      continue
    }
    const assetVersionId = entry.file?.assetVersionId
    const bytes = assetVersionId ? fetched.get(assetVersionId) : undefined
    if (!assetVersionId || !bytes) packageInvalid()
    const storageKey = storageKeyFor(entry, assetVersionId)
    storageByEntry.set(entry.id, storageKey)
    if (!plans.has(storageKey)) plans.set(storageKey, planFile(entry, bytes, assetVersionId))
  }
  const files = [...plans.values()].sort((left, right) => left.storageKey.localeCompare(right.storageKey))
  const assets = entries.map((entry) => exportAssetJson(entry, storageByEntry.get(entry.id) ?? null))
  const manifest = {
    app: 'infinite-canvas',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    assets,
    files: files.map((file) => ({
      storageKey: file.storageKey,
      path: file.path,
      mimeType: file.mimeType,
      bytes: file.bytes,
    })),
  }
  const zip = writeZipEntries([
    { name: 'assets.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    ...files.map((file) => ({ name: file.path, bytes: fetched.get(file.assetVersionId)! })),
  ])
  return {
    fileName: '我的素材.zip',
    mimeType: 'application/zip',
    zip,
    byteSize: zip.length,
    sha256: sha256Hex(zip),
    assets,
    files: files.map((file) => ({
      storageKey: file.storageKey,
      path: file.path,
      mimeType: file.mimeType,
      bytes: file.bytes,
      sha256: file.sha256,
    })),
  }
}
