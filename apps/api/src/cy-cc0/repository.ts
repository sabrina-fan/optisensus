import { sha256, catalogFingerprint } from './fingerprint.ts'
import { randomUUID } from 'node:crypto'
import { link, mkdir, open, readFile, realpath, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import type { ImportsStore } from '../imports-store.ts'
import type { BundleItem, Manifest } from '../imports/bundle-policy.ts'
import { reviewBundle } from '../imports/bundle-review.ts'
import { isRecord } from '../imports/util.ts'
import type { CyCc0CatalogRepository } from './synchronizer.ts'
import type { CyCc0CatalogEntry, CyCc0CatalogMetadata, CyCc0CatalogSnapshot, CyCc0Mode } from './types.ts'

const SEARCH_WORDS = new Set(['mouse', 'swish', 'interface'])
const ACTION_KINDS = new Set(['tap', 'swipe', 'pop', 'chime'])
const PAGE_URL = /^https:\/\/opengameart\.org\/content\/[a-z0-9][a-z0-9_-]{0,127}$/u
const FILE_URL = /^https:\/\/opengameart\.org\/sites\/default\/files\/[\w./-]{1,220}$/u
const SHA256 = /^[a-f0-9]{64}$/u
const MAX_AUDIO_BYTES = 4 * 1024 * 1024

function validDate(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))
}

function matches(value: unknown, pattern: RegExp) {
  return typeof value === 'string' && pattern.test(value)
}
function text(value: unknown, max: number) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}
function selection(value: unknown, allowed: Set<string>) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((term: unknown) => typeof term === 'string' && allowed.has(term)) &&
    new Set(value).size === value.length
  )
}
function validAudio(v: Record<string, unknown>) {
  const type = v.format === 'wav' ? 'audio/wav' : v.format === 'mp3' ? 'audio/mpeg' : null
  return (
    type !== null &&
    type === v.contentType &&
    typeof v.bytes === 'number' &&
    Number.isSafeInteger(v.bytes) &&
    v.bytes > 0 &&
    v.bytes <= MAX_AUDIO_BYTES &&
    matches(v.sha256, SHA256)
  )
}
function validLicense(v: Record<string, unknown>) {
  return (
    text(v.author, 120) &&
    text(v.title, 200) &&
    v.license === 'CC0-1.0' &&
    v.licenseUrl === 'https://creativecommons.org/publicdomain/zero/1.0/' &&
    v.reviewStatus === 'approved' &&
    v.usageScope === 'cy-action-effect' &&
    validDate(v.verifiedAt)
  )
}
function validOrigin(v: Record<string, unknown>) {
  const id = /^cycc0_[a-f0-9]{24}$/u
  return (
    matches(v.assetId, id) &&
    matches(v.versionId, id) &&
    matches(v.pageUrl, PAGE_URL) &&
    matches(v.downloadUrl, FILE_URL)
  )
}
function parseEntry(value: unknown): CyCc0CatalogEntry | null {
  if (!isRecord(value) || !validOrigin(value) || !validLicense(value) || !validAudio(value)) return null
  const duration = value.durationSeconds
  if (typeof duration !== 'number' || !(duration > 0 && duration <= 5)) return null
  if (!selection(value.terms, SEARCH_WORDS) || !selection(value.kinds, ACTION_KINDS)) return null
  return value as CyCc0CatalogEntry
}
function validHeader(value: Record<string, unknown>) {
  return (
    value.formatVersion === 1 &&
    matches(value.fingerprint, SHA256) &&
    validDate(value.syncedAt) &&
    typeof value.rejectedCount === 'number' &&
    Number.isSafeInteger(value.rejectedCount) &&
    value.rejectedCount >= 0
  )
}
export function readCyCc0CatalogMetadata(value: unknown): CyCc0CatalogMetadata | null {
  if (!isRecord(value) || !validHeader(value)) return null
  if (!validMode(value.mode)) return null
  if (!Array.isArray(value.entries) || value.entries.length > 512) return null
  const entries: CyCc0CatalogEntry[] = []
  for (const raw of value.entries) {
    const entry = parseEntry(raw)
    if (!entry) return null
    entries.push(entry)
  }
  if (new Set(entries.map((entry) => entry.assetId)).size !== entries.length) return null
  if (catalogFingerprint(value.mode, entries) !== value.fingerprint) return null
  return {
    formatVersion: 1,
    mode: value.mode,
    fingerprint: value.fingerprint,
    syncedAt: value.syncedAt as string,
    rejectedCount: value.rejectedCount as number,
    entries,
  }
}

async function linkUnoverwritable(target: string, bytes: Buffer, mode: number): Promise<void> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(temporary, 'wx', mode)
    await handle.writeFile(bytes)
    await handle.sync()
    await handle.close()
    handle = undefined
    try {
      await link(temporary, target)
    } catch (error) {
      if (!isRecord(error) || error.code !== 'EEXIST') throw error
    }
  } finally {
    await handle?.close().catch(() => undefined)
    await rm(temporary, { force: true }).catch(() => undefined)
  }
}

async function sameFile(path: string, bytes: Buffer): Promise<boolean> {
  try {
    const existing = await readFile(path)
    return existing.byteLength === bytes.byteLength && sha256(existing) === sha256(bytes)
  } catch {
    return false
  }
}

async function putImmutable(path: string, bytes: Buffer): Promise<void> {
  if (await sameFile(path, bytes)) return
  await linkUnoverwritable(path, bytes, 0o600)
  if (!(await sameFile(path, bytes))) throw new Error('内容寻址文件已存在但与写入内容不一致')
}

function bundleKey(entry: CyCc0CatalogEntry): string {
  return `library.cycc0-${entry.assetId.slice(-15)}-${entry.versionId.slice(-15)}.${entry.format}`
}

function bundleItem(entry: CyCc0CatalogEntry): BundleItem {
  return {
    key: bundleKey(entry),
    kind: 'cy-sound',
    title: entry.title,
    visibility: 'shared',
    reason: 'approved',
    sources: [sha256(entry.pageUrl), sha256(entry.downloadUrl)],
    media: [
      {
        key: 'audio',
        contentType: entry.contentType,
        sha256: entry.sha256,
        bytes: entry.bytes,
        visibility: 'shared',
      },
    ],
    payload: {
      role: 'effect',
      kind: entry.kinds[0]!,
      kinds: entry.kinds,
      license: entry.license,
      author: entry.author,
      source: entry.pageUrl,
      downloadUrl: entry.downloadUrl,
      seconds: entry.durationSeconds,
      catalogAssetId: entry.assetId,
      catalogVersionId: entry.versionId,
      format: entry.format,
      usageScope: entry.usageScope,
      reviewStatus: entry.reviewStatus,
    },
  }
}

export class BundleCyCc0CatalogRepository implements CyCc0CatalogRepository {
  private readonly database: () => Promise<Pick<ImportsStore, 'bundles'>>
  private readonly root: string

  constructor(database: () => Promise<Pick<ImportsStore, 'bundles'>>, root: string) {
    this.database = database
    this.root = root
    if (!isAbsolute(root)) throw new Error('随包资源目录必须是绝对路径')
  }

  async read(): Promise<CyCc0CatalogSnapshot | null> {
    const { bundles } = await this.database()
    const head = await bundles.cyCc0Head()
    if (!head || head.status !== 'active' || !isRecord(head.report)) return null
    const metadata = readCyCc0CatalogMetadata(head.report.catalog)
    if (!metadata) return null
    return {
      version: head.version,
      mode: metadata.mode,
      fingerprint: metadata.fingerprint,
      syncedAt: metadata.syncedAt,
      entries: metadata.entries,
    }
  }

  async replace(input: {
    mode: CyCc0Mode
    fingerprint: string
    syncedAt: string
    rejectedCount: number
    entries: readonly CyCc0CatalogEntry[]
    files: readonly { sha256: string; bytes: Buffer }[]
  }): Promise<{ version: number; fingerprint: string }> {
    if (!input.entries.length) throw new Error('CC0 目录条目数无效')
    if (!readCyCc0CatalogMetadata({ ...input, formatVersion: 1 })) throw new Error('CC0 目录摘要不一致')
    const { bundles } = await this.database()
    const head = await bundles.cyCc0Head()
    const current = activeMetadata(head)
    if (head && current?.fingerprint === input.fingerprint)
      return { version: head.version, fingerprint: current.fingerprint }
    const manifests = await this.storeObjects(input)
    const version = (head?.version ?? 0) + 1
    const manifest: Manifest = {
      source: 'cy-cc0',
      sourceSha256: input.fingerprint,
      version,
      targetUserId: null,
      items: input.entries.map(bundleItem),
    }
    const bytes = Buffer.from(JSON.stringify(manifest), 'utf8')
    const release = sha256(bytes)
    await putImmutable(join(manifests, release + '.json'), bytes)
    const published = await reviewBundle(release, manifest, false, {
      formatVersion: 1,
      mode: input.mode,
      fingerprint: input.fingerprint,
      syncedAt: input.syncedAt,
      rejectedCount: input.rejectedCount,
      entries: input.entries,
    })
    if (published.report.counts.failed || published.entries.length !== input.entries.length)
      throw new Error('CC0 目录资源未通过发布复核')
    await bundles.publish(published, 'system:cy-cc0-sync')
    return { version, fingerprint: input.fingerprint }
  }

  private async storeObjects(input: Parameters<CyCc0CatalogRepository['replace']>[0]) {
    const root = await realpath(this.root).catch(async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 })
      return realpath(this.root)
    })
    const objects = join(root, 'objects')
    const manifests = join(root, 'manifests')
    await Promise.all([
      mkdir(objects, { recursive: true, mode: 0o700 }),
      mkdir(manifests, { recursive: true, mode: 0o700 }),
    ])
    const files = new Map(input.files.map((file) => [file.sha256, file.bytes]))
    for (const entry of input.entries) {
      const bytes = files.get(entry.sha256) ?? (await readFile(join(objects, entry.sha256)).catch(() => null))
      if (!bytes || bytes.byteLength !== entry.bytes || sha256(bytes) !== entry.sha256)
        throw new Error('CC0 目录缺少已校验的音频对象')
      await putImmutable(join(objects, entry.sha256), bytes)
    }
    return manifests
  }
  async withdraw(): Promise<void> {
    const { bundles } = await this.database()
    const head = await bundles.cyCc0Head()
    if (head?.status === 'active') await bundles.withdraw(head.id, 'system:cy-cc0-sync')
  }
}

function validMode(mode: unknown): mode is CyCc0Mode {
  return mode === 'live' || mode === 'fixture'
}

function activeMetadata(head: { status: string; report: unknown } | null) {
  return head?.status === 'active' && isRecord(head.report)
    ? readCyCc0CatalogMetadata(head.report.catalog)
    : null
}
