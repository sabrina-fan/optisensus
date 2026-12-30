import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { CY_CC0_SEARCH_WORDS, type CyCc0SearchWord } from './protocol.ts'
import type { CyCc0QueryCache, CyCc0State, CyCc0StoredStatus } from './types.ts'

const STATE_FILE = 'state.json'
const QUERY_DIRECTORY = 'queries'

function validWord(word: string): word is CyCc0SearchWord {
  return (CY_CC0_SEARCH_WORDS as readonly string[]).includes(word)
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function count(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}
function nullableText(v: unknown): v is string | null {
  return v === null || typeof v === 'string'
}
function parseStatus(value: unknown): CyCc0StoredStatus | null {
  const row = record(value)
  if (!row || row.formatVersion !== 1) return null
  const states: readonly CyCc0State[] = ['disabled', 'unavailable', 'syncing', 'ready', 'offline']
  if (!states.includes(row.state as CyCc0State)) return null
  if (!knownMode(row.mode)) return null
  if (!count(row.itemCount)) return null
  if (!nullableText(row.updatedAt)) return null
  if (!nullableText(row.nextRefreshAt)) return null
  if (!count(row.rejectedCount)) return null
  if (!nullableText(row.fingerprint)) return null
  return {
    formatVersion: 1,
    state: row.state as CyCc0State,
    mode: row.mode,
    itemCount: row.itemCount,
    updatedAt: row.updatedAt,
    nextRefreshAt: row.nextRefreshAt,
    rejectedCount: row.rejectedCount,
    fingerprint: row.fingerprint,
  }
}

function parseQuery(value: unknown): CyCc0QueryCache | null {
  const row = record(value)
  if (!row || row.formatVersion !== 1 || typeof row.word !== 'string' || !validWord(row.word)) return null
  if (typeof row.fetchedAt !== 'string' || !Number.isFinite(Date.parse(row.fetchedAt))) return null
  if (!Array.isArray(row.urls) || row.urls.length > 24) return null
  if (
    !row.urls.every(
      (url) =>
        typeof url === 'string' &&
        /^https:\/\/opengameart\.org\/content\/[a-z0-9][a-z0-9_-]{0,127}$/u.test(url),
    )
  )
    return null
  return { formatVersion: 1, word: row.word, fetchedAt: row.fetchedAt, urls: row.urls as string[] }
}

async function atomicJson(path: string, value: unknown): Promise<void> {
  const temporary = path + '.' + process.pid + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
}

async function readJson(path: string): Promise<unknown> {
  try {
    const text = await readFile(path, 'utf8')
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export class CyCc0CacheStore {
  readonly root: string

  constructor(root: string) {
    if (!isAbsolute(root)) throw new Error('CC0 缓存目录必须是绝对路径')
    this.root = root
  }

  private queryPath(word: CyCc0SearchWord): string {
    return join(this.root, QUERY_DIRECTORY, word + '.json')
  }

  async readStatus(): Promise<CyCc0StoredStatus | null> {
    return parseStatus(await readJson(join(this.root, STATE_FILE)))
  }

  async writeStatus(status: CyCc0StoredStatus): Promise<void> {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    await atomicJson(join(this.root, STATE_FILE), status)
  }

  async readQuery(
    word: CyCc0SearchWord,
    options: { now: Date; ttlMs: number },
  ): Promise<CyCc0QueryCache | null> {
    const value = parseQuery(await readJson(this.queryPath(word)))
    if (!value || value.word !== word) return null
    const age = options.now.getTime() - Date.parse(value.fetchedAt)
    return age >= 0 && age < options.ttlMs ? value : null
  }

  async writeQuery(value: CyCc0QueryCache): Promise<void> {
    if (!validWord(value.word) || !parseQuery(value)) throw new Error('CC0 查询缓存无效')
    await mkdir(join(this.root, QUERY_DIRECTORY), { recursive: true, mode: 0o700 })
    await atomicJson(this.queryPath(value.word), value)
  }
}

function knownMode(mode: unknown): mode is 'live' | 'fixture' {
  return mode === 'live' || mode === 'fixture'
}
