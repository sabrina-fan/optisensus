import { DatabaseSync } from 'node:sqlite'
import { parseAssetPackage } from '../personal-assets/package.ts'
import { parseCreateEntryBody, parsePackageFile, type CreateEntryInput } from '../personal-assets/policy.ts'
import { MAX_PACKAGE_BYTES } from '../personal-assets/zip.ts'
import { referenceDigest } from './adapter-util.ts'
import { sqliteMainTables } from './local-sqlite.ts'
import { digestJson, isRecord, sanitizeValue, sha256, type JsonRecord } from './util.ts'
import { readZip } from './zip.ts'

type Media = { data: Buffer; mime: string; path: string; hash: string }
type Unavailable = {
  reason: 'MISSING' | 'OVERSIZE' | 'CONFLICT' | 'INVALID' | 'EXCLUDED'
  reference?: string
}
type MediaIndex = Map<string, Media | Unavailable>
export type PersonalItem = { entry: CreateEntryInput; identity: string } | Unavailable
export type PersonalSource = { items: PersonalItem[]; split: boolean; unmatched: number }

function indexFile(raw: JsonRecord, members: Map<string, Buffer>): Media | Unavailable {
  if (typeof raw.path !== 'string') return { reason: 'INVALID' }
  const data = members.get(raw.path)
  if (!data) return { reason: 'MISSING' }
  if (raw.bytes !== data.length || !data.length) return { reason: 'INVALID' }
  const hash = sha256(data)
  if (raw.sha256 !== undefined && raw.sha256 !== hash) return { reason: 'INVALID' }
  if (data.length > MAX_PACKAGE_BYTES) return { reason: 'OVERSIZE' }
  const { sha256: _digest, ...fields } = raw
  const file = parsePackageFile(fields)
  return { data, hash, mime: file.mimeType, path: file.path }
}

function mediaIndex(files: unknown[], members: Map<string, Buffer>) {
  const index: MediaIndex = new Map()
  for (const file of files) {
    if (!isRecord(file) || typeof file.storageKey !== 'string') throw new Error('INVALID_FILE')
    const key = file.storageKey
    const previous = index.get(key)
    let next: Media | Unavailable
    try {
      next = indexFile(file, members)
    } catch {
      next = { reason: 'INVALID' }
    }
    if (!previous) index.set(key, next)
    else if (
      'reason' in previous ||
      'reason' in next ||
      previous.hash !== next.hash ||
      previous.mime !== next.mime
    )
      index.set(key, { reason: 'CONFLICT' })
  }
  return index
}

function item(raw: unknown, files: MediaIndex): PersonalItem {
  if (!isRecord(raw) || !isRecord(raw.data)) return { reason: 'INVALID' }
  if (sanitizeValue(raw).credentialBearing) return { reason: 'EXCLUDED' }
  const { kind, title, tags, category, source, metadata, data } = raw
  const common = { kind, title, tags, category, source, metadata }
  if (kind === 'text') {
    const entry = parseCreateEntryBody({ ...common, content: data.content })
    return { entry, identity: digestJson([raw.id, entry]) }
  }
  if (kind !== 'image' && kind !== 'video' && kind !== 'audio') return { reason: 'INVALID' }
  return mediaItem({ ...common, kind }, data, files)
}

function matches(media: Media, data: JsonRecord, kind: string) {
  return (
    media.mime.startsWith(kind + '/') &&
    (data.mimeType === undefined || data.mimeType === media.mime) &&
    (data.sha256 === undefined || data.sha256 === media.hash) &&
    (data.bytes === undefined || data.bytes === media.data.length)
  )
}

function mediaItem(common: JsonRecord & { kind: string }, data: JsonRecord, files: MediaIndex): PersonalItem {
  const { kind } = common
  const key = data.storageKey
  if (typeof key !== 'string' || !key) return { reason: 'INVALID' }
  const media = files.get(key)
  const reference = referenceDigest(key)
  if (!media) return { reason: 'MISSING', reference }
  if ('reason' in media) return { ...media, reference }
  if (!matches(media, data, kind)) return { reason: 'INVALID', reference }
  const entry = parseCreateEntryBody({
    ...common,
    contentBase64: media.data.toString('base64'),
    fileName: data.fileName ?? media.path.slice(6),
    contentType: media.mime,
    width: data.width,
    height: data.height,
    durationMs: data.durationMs,
  })
  return { entry, identity: digestJson([kind, key, media.hash]) }
}

function convert(assets: unknown[], files: MediaIndex): PersonalItem[] {
  return assets.map((raw) => {
    try {
      return item(raw, files)
    } catch {
      return { reason: 'INVALID' }
    }
  })
}

// 小包先走正式归档解析。大包或重复键包以清单逐件重建，仍由个人资产创建策略校验。
function packageMedia(bytes: Buffer, files: unknown[], members: Map<string, Buffer>) {
  if (bytes.length <= MAX_PACKAGE_BYTES) {
    try {
      const parsed = parseAssetPackage(bytes)
      const index: MediaIndex = new Map()
      for (const file of parsed.files) {
        const data = parsed.fileBytes.get(file.storageKey)
        if (!data?.length) index.set(file.storageKey, { reason: 'INVALID' })
        else index.set(file.storageKey, { data, hash: sha256(data), mime: file.mimeType, path: file.path })
      }
      return { files: index, split: false }
    } catch {
      // 有效部分与无法迁移部分分别报告。
    }
  }
  return { files: mediaIndex(files, members), split: true }
}

export function personalZip(bytes: Buffer): PersonalSource {
  const members = readZip(bytes)
  const manifest = members.get('assets.json')
  if (!manifest) throw new Error('NOT_PERSONAL')
  const m: unknown = JSON.parse(manifest.toString('utf8'))
  if (
    !isRecord(m) ||
    m.app !== 'infinite-canvas' ||
    m.version !== 1 ||
    !Array.isArray(m.assets) ||
    !Array.isArray(m.files) ||
    !m.assets.length
  )
    throw new Error('INVALID_MANIFEST')
  const paths = new Set(m.files.map((f: unknown) => (isRecord(f) ? f.path : null)))
  if ([...members.keys()].some((path) => path !== 'assets.json' && !paths.has(path)))
    throw new Error('UNKNOWN_MEMBER')
  const source = packageMedia(bytes, m.files, members)
  const files = source.files
  const referenced = new Set(
    m.assets.map((a: unknown) => (isRecord(a) && isRecord(a.data) ? a.data.storageKey : null)),
  )
  return {
    items: convert(m.assets, files),
    split: source.split,
    unmatched: [...files.keys()].filter((k) => !referenced.has(k)).length,
  }
}

export function personalSqlite(bytes: Buffer, userId: string): PersonalSource {
  const db = new DatabaseSync(':memory:')
  try {
    db.deserialize(bytes)
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    if (!sqliteMainTables(db).has('user_configs')) throw new Error('NO_CONFIG')
    const rows = db
      .prepare('SELECT asset_data FROM [user_configs] WHERE CAST(user_id AS TEXT)=? LIMIT 2')
      .all(userId)
    const value = rows[0]?.asset_data
    if (rows.length !== 1 || typeof value !== 'string') throw new Error('OWNER_UNRESOLVED')
    const m: unknown = JSON.parse(value)
    if (!isRecord(m) || !Array.isArray(m.assets)) throw new Error('INVALID_MANIFEST')
    return { items: convert(m.assets, new Map()), split: false, unmatched: 0 }
  } finally {
    db.close()
  }
}
