import { importFile, transientStatus } from './audio-import.ts'
import { catalogFingerprint } from './fingerprint.ts'
import {
  CY_CC0_SEARCH_WORDS,
  openGameArtSearchUrl,
  parseSearchResults,
  parseSoundPage,
  searchEvidenceValid,
  type CyCc0SearchWord,
} from './protocol.ts'
import type { CyCc0Fetch } from './source.ts'
import type { CyCc0CacheStore } from './store.ts'
import type {
  CyCc0CatalogEntry,
  CyCc0CatalogSnapshot,
  CyCc0Mode,
  CyCc0PublicStatus,
  CyCc0StoredStatus,
} from './types.ts'

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const RETRY_MS = 15 * 60 * 1000
const DEFAULT_MAX_AUDIO_BYTES = 4 * 1024 * 1024

export type CyCc0CatalogRepository = {
  read(): Promise<CyCc0CatalogSnapshot | null>
  replace(input: {
    mode: CyCc0Mode
    fingerprint: string
    syncedAt: string
    rejectedCount: number
    entries: readonly CyCc0CatalogEntry[]
    files: readonly { sha256: string; bytes: Buffer }[]
  }): Promise<{ version: number; fingerprint: string }>
  withdraw(): Promise<void>
}

export type CyCc0CatalogSynchronizerOptions = {
  mode: CyCc0Mode
  cache: CyCc0CacheStore
  repository: CyCc0CatalogRepository
  source: CyCc0Fetch
  probeAudio: (bytes: Buffer) => Promise<{ durationSeconds: number }>
  now?: () => Date
  cacheTtlMs?: number
  maxAudioBytes?: number
}

export type CyCc0SyncOptions = {
  force?: boolean
}

export class CyCc0CatalogSynchronizer {
  private readonly options: CyCc0CatalogSynchronizerOptions
  private readonly now: () => Date
  private readonly cacheTtlMs: number
  private readonly maxAudioBytes: number
  private active: Promise<CyCc0PublicStatus> | undefined

  constructor(options: CyCc0CatalogSynchronizerOptions) {
    this.options = options
    this.now = options.now ?? (() => new Date())
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_TTL_MS
    this.maxAudioBytes = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
    if (!Number.isSafeInteger(this.cacheTtlMs) || this.cacheTtlMs < 1) throw new Error('CC0 缓存有效期无效')
    if (!Number.isSafeInteger(this.maxAudioBytes) || this.maxAudioBytes < 1)
      throw new Error('CC0 音频大小上限无效')
  }

  async status(): Promise<CyCc0PublicStatus> {
    let snapshot: CyCc0CatalogSnapshot | null = null
    try {
      snapshot = await this.options.repository.read()
    } catch {
      return this.publicStatus(null, {
        formatVersion: 1,
        state: 'offline',
        mode: this.options.mode,
        itemCount: 0,
        updatedAt: null,
        nextRefreshAt: null,
        rejectedCount: 0,
        fingerprint: null,
      })
    }
    if (snapshot?.mode !== this.options.mode) snapshot = null
    const stored = await this.cachedStatus()
    return this.describe(snapshot, stored)
  }

  private async cachedStatus() {
    const cached = await this.options.cache.readStatus()
    if (cached?.mode !== this.options.mode) return null
    if (cached.state === 'syncing' && !this.active) return { ...cached, state: 'offline' as const }
    return cached
  }

  private describe(snapshot: CyCc0CatalogSnapshot | null, stored: CyCc0StoredStatus | null) {
    if (snapshot) {
      return this.publicStatus(snapshot, {
        formatVersion: 1,
        state: stored ? stored.state : 'ready',
        mode: snapshot.mode,
        itemCount: snapshot.entries.length,
        updatedAt: stored?.updatedAt ?? snapshot.syncedAt,
        nextRefreshAt: stored?.nextRefreshAt ?? null,
        rejectedCount: stored?.rejectedCount ?? 0,
        fingerprint: snapshot.fingerprint,
      })
    }
    return this.emptyStatus(stored)
  }
  private emptyStatus(stored: CyCc0StoredStatus | null) {
    if (stored) return this.publicStatus(null, { ...stored, itemCount: 0 })
    return this.publicStatus(null, {
      formatVersion: 1,
      state: 'unavailable',
      mode: this.options.mode,
      itemCount: 0,
      updatedAt: null,
      nextRefreshAt: null,
      rejectedCount: 0,
      fingerprint: null,
    })
  }

  sync(options: CyCc0SyncOptions = {}): Promise<CyCc0PublicStatus> {
    if (this.active) return this.active
    const running = this.run(options.force === true).finally(() => {
      if (this.active === running) this.active = undefined
    })
    this.active = running
    return running
  }

  private async writeStatus(status: CyCc0StoredStatus): Promise<CyCc0PublicStatus> {
    await this.options.cache.writeStatus(status)
    return this.status()
  }

  private publicStatus(snapshot: CyCc0CatalogSnapshot | null, status: CyCc0StoredStatus): CyCc0PublicStatus {
    const state = status.state
    const count = snapshot?.entries.length ?? status.itemCount
    return {
      configured: true,
      onlineEnabled: status.mode === 'live',
      mode: snapshot?.mode ?? status.mode,
      fixture: (snapshot?.mode ?? status.mode) === 'fixture',
      state,
      itemCount: count,
      updatedAt: status.updatedAt,
      nextRefreshAt: status.nextRefreshAt,
      rejectedCount: status.rejectedCount,
      message: this.messageOf(state, count, status.mode),
    }
  }

  private messageOf(state: CyCc0PublicStatus['state'], count: number, mode: CyCc0Mode): string {
    if (state === 'unavailable')
      return mode === 'fixture' ? '协议替身尚未验证，将使用本地音效' : '目录尚未同步，将使用本地音效'
    if (mode === 'fixture') return this.fixtureMessage(state, count)
    if (state === 'syncing') return count > 0 ? '目录正在同步，继续使用现有条目' : '目录正在同步'
    if (state === 'ready')
      return count > 0 ? `目录已就绪，共 ${count} 个 CC0 音效` : '目录为空，出片将回退本地音效'
    if (state === 'offline')
      return count > 0 ? '外站暂不可用，继续使用已核验目录' : '外站暂不可用，将回退本地音效'
    return '联网目录未启用，仅使用本地音效'
  }

  private fixtureMessage(state: CyCc0PublicStatus['state'], count: number) {
    if (state === 'syncing') return '协议替身目录正在验证，不代表真实外站结果'
    if (state === 'ready') return `协议替身已验证 ${count} 个 CC0 音效，非真实联网`
    return count ? '协议替身验证失败，继续使用已核验目录' : '协议替身验证失败，将使用本地音效回退'
  }

  private async run(force: boolean) {
    const { mode, repository, cache } = this.options
    const snapshot = await repository.read()
    const previous = snapshot?.mode === mode ? snapshot : null
    const now = this.now()
    const last = await this.cachedStatus()
    if (fresh(last, previous, mode, now, force)) return this.status()
    const initial = syncStatus(previous, mode)
    await cache.writeStatus(initial)
    const batch = await this.collect(previous?.entries ?? [], force || !last, now)
    const entries = uniqueEntries(batch.entries)
    const fingerprint = catalogFingerprint(mode, entries)
    const syncedAt = now.toISOString()
    try {
      await this.publish(batch, previous, entries, fingerprint, syncedAt)
    } catch {
      return this.writeStatus({
        ...initial,
        state: 'offline',
        nextRefreshAt: new Date(now.getTime() + RETRY_MS).toISOString(),
      })
    }
    return this.complete(batch, initial, now, entries.length, fingerprint)
  }
  private async publish(
    batch: Batch,
    previous: CyCc0CatalogSnapshot | null,
    entries: readonly CyCc0CatalogEntry[],
    fingerprint: string,
    syncedAt: string,
  ) {
    const { mode, repository } = this.options
    if (!entries.length && previous) await repository.withdraw()
    if (entries.length && fingerprint !== previous?.fingerprint) {
      const files = [...batch.files].map(([sha256, bytes]) => ({ sha256, bytes }))
      await repository.replace({
        mode,
        fingerprint,
        syncedAt,
        rejectedCount: batch.rejectedCount,
        entries,
        files,
      })
    }
  }
  private complete(
    batch: Batch,
    initial: CyCc0StoredStatus,
    now: Date,
    itemCount: number,
    fingerprint: string,
  ) {
    const delay = batch.offline ? RETRY_MS : this.cacheTtlMs
    return this.writeStatus({
      ...initial,
      state: batch.offline ? 'offline' : 'ready',
      itemCount,
      updatedAt: now.toISOString(),
      nextRefreshAt: new Date(now.getTime() + delay).toISOString(),
      rejectedCount: batch.rejectedCount,
      fingerprint,
    })
  }

  private async query(word: CyCc0SearchWord, force: boolean, now: Date) {
    const { cache, source } = this.options
    try {
      const cached = force ? null : await cache.readQuery(word, { now, ttlMs: this.cacheTtlMs })
      if (cached) return cached.urls
      const response = await source.get(openGameArtSearchUrl(word))
      if (response.status !== 200) return null
      const html = response.bytes.toString('utf8')
      if (!searchEvidenceValid(word, html)) return null
      const urls = parseSearchResults(word, html)
      await cache.writeQuery({ formatVersion: 1, word, fetchedAt: now.toISOString(), urls })
      return urls
    } catch {
      return null
    }
  }

  private async collect(previous: readonly CyCc0CatalogEntry[], force: boolean, now: Date) {
    const pages = new Map<string, Set<CyCc0SearchWord>>()
    const failed = new Set<string>()
    for (const word of CY_CC0_SEARCH_WORDS) {
      const urls = await this.query(word, force, now)
      if (!urls) failed.add(word)
      else for (const url of urls) addPage(pages, url, word)
    }
    const batch: Batch = {
      entries: previous.filter(
        (old) => !pages.has(old.pageUrl) && old.terms.some((term) => failed.has(term)),
      ),
      files: new Map(),
      remaining: 64 * 1024 * 1024,
      rejectedCount: 0,
      offline: failed.size > 0,
    }
    for (const [url, words] of pages) {
      await this.collectPage(
        batch,
        url,
        [...words],
        previous.filter((old) => old.pageUrl === url),
      )
    }
    return batch
  }

  private async collectPage(
    batch: Batch,
    pageUrl: string,
    words: CyCc0SearchWord[],
    previous: readonly CyCc0CatalogEntry[],
  ) {
    const response = await this.fetchPage(pageUrl)
    if (!response.ok) return rejectEntry(batch, response.transient, previous)
    const page = parseSoundPage(pageUrl, response.html, words)
    if (!page) return rejectEntry(batch, false, [])
    for (const file of page.files) {
      const imported = await importFile(this.options, this.maxAudioBytes, {
        ...page,
        pageUrl,
        file,
        previous,
      })
      if (!imported.ok) {
        rejectEntry(
          batch,
          imported.transient,
          previous.filter((old) => old.downloadUrl === file.url),
        )
        continue
      }
      const { entry, bytes } = imported
      if (!batch.files.has(entry.sha256)) {
        if (bytes.length > batch.remaining) {
          batch.rejectedCount++
          continue
        }
        batch.remaining -= bytes.length
        batch.files.set(entry.sha256, bytes)
      }
      batch.entries.push(entry)
    }
  }

  private async fetchPage(
    pageUrl: string,
  ): Promise<{ ok: true; html: string } | { ok: false; transient: boolean }> {
    try {
      const response = await this.options.source.get(pageUrl)
      if (response.status === 200) return { ok: true, html: response.bytes.toString('utf8') }
      return { ok: false, transient: transientStatus(response.status) }
    } catch {
      return { ok: false, transient: true }
    }
  }
}

function addPage(pages: Map<string, Set<CyCc0SearchWord>>, url: string, word: CyCc0SearchWord): void {
  const words = pages.get(url) ?? new Set<CyCc0SearchWord>()
  words.add(word)
  pages.set(url, words)
}

function uniqueEntries(entries: readonly CyCc0CatalogEntry[]): readonly CyCc0CatalogEntry[] {
  const byId = new Map<string, CyCc0CatalogEntry>()
  for (const entry of entries) {
    const key = entry.assetId + '\0' + entry.versionId
    const existing = byId.get(key)
    if (!existing) {
      byId.set(key, entry)
      continue
    }
    byId.set(key, {
      ...existing,
      terms: [...new Set([...existing.terms, ...entry.terms])].sort(),
      kinds: [...new Set([...existing.kinds, ...entry.kinds])],
    })
  }
  return [...byId.values()].sort(
    (left, right) =>
      left.assetId.localeCompare(right.assetId) || left.versionId.localeCompare(right.versionId),
  )
}

type Batch = {
  entries: CyCc0CatalogEntry[]
  files: Map<string, Buffer>
  remaining: number
  rejectedCount: number
  offline: boolean
}
function rejectEntry(batch: Batch, transient: boolean, previous: readonly CyCc0CatalogEntry[]) {
  batch.rejectedCount++
  if (transient) {
    batch.offline = true
    batch.entries.push(...previous)
  }
}
function fresh(
  last: CyCc0StoredStatus | null,
  previous: CyCc0CatalogSnapshot | null,
  mode: CyCc0Mode,
  now: Date,
  force: boolean,
) {
  return (
    !force &&
    last?.state === 'ready' &&
    last.fingerprint === (previous?.fingerprint ?? catalogFingerprint(mode, [])) &&
    last.nextRefreshAt &&
    Date.parse(last.nextRefreshAt) > now.getTime()
  )
}

function syncStatus(previous: CyCc0CatalogSnapshot | null, mode: CyCc0Mode): CyCc0StoredStatus {
  return {
    formatVersion: 1,
    state: 'syncing',
    mode,
    itemCount: previous?.entries.length ?? 0,
    updatedAt: previous?.syncedAt ?? null,
    nextRefreshAt: null,
    rejectedCount: 0,
    fingerprint: previous?.fingerprint ?? null,
  }
}
