import { createHash } from 'node:crypto'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

export type FileFact = {
  path: string
  rel: string
  size: number
  mode: number
}

export async function walkFiles(root: string, base = root): Promise<FileFact[]> {
  let names: string[]
  try {
    names = await readdir(root)
  } catch {
    return []
  }
  const out: FileFact[] = []
  for (const name of names) {
    const path = join(root, name)
    const info = await lstat(path).catch(() => undefined)
    if (info === undefined) continue
    if (info.isDirectory()) {
      out.push(...(await walkFiles(path, base)))
      continue
    }
    if (info.isFile()) {
      out.push({ path, rel: relative(base, path), size: info.size, mode: info.mode & 0o777 })
    }
  }
  return out
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export type BusinessCasInspection = {
  objects: number
  bytes: number
  tmpFiles: number
  unexpectedFiles: number
  layoutValid: boolean
}

export async function inspectBusinessCas(casRoot: string): Promise<BusinessCasInspection> {
  const files = await walkFiles(casRoot)
  let objects = 0
  let bytes = 0
  let tmpFiles = 0
  let unexpectedFiles = 0
  for (const file of files) {
    const normalized = file.rel.split('\\').join('/')
    if (normalized.startsWith('tmp/')) {
      tmpFiles += 1
      continue
    }
    if (/^objects\/[0-9a-f]{2}\/[0-9a-f]{64}$/u.test(normalized)) {
      objects += 1
      bytes += file.size
      const data = await readFile(file.path).catch(() => undefined)
      if (data === undefined || data.length !== file.size) unexpectedFiles += 1
      continue
    }
    unexpectedFiles += 1
  }
  return { objects, bytes, tmpFiles, unexpectedFiles, layoutValid: unexpectedFiles === 0 }
}

export type WorkerCasInspection = {
  objects: number
  bytes: number
  tmpFiles: number
  workEntries: number
  readonlyOk: boolean
  digestOk: boolean
  layoutValid: boolean
}

export async function inspectWorkerCas(workerWork: string): Promise<WorkerCasInspection> {
  const cacheRoot = resolve(workerWork, '.platform-cas-cache')
  const files = await walkFiles(cacheRoot)
  let objects = 0
  let bytes = 0
  let tmpFiles = 0
  let readonlyOk = true
  let digestOk = true
  let layoutValid = true
  for (const file of files) {
    const normalized = file.rel.split('\\').join('/')
    if (normalized.startsWith('v1/tmp/')) {
      tmpFiles += 1
      continue
    }
    const match = /^v1\/scopes\/([0-9a-f]{64})\/objects\/([0-9a-f]{64})$/u.exec(normalized)
    if (match === null) {
      layoutValid = false
      continue
    }
    objects += 1
    bytes += file.size
    if ((file.mode & 0o222) !== 0) readonlyOk = false
    const data = await readFile(file.path).catch(() => undefined)
    if (data === undefined) digestOk = false
    else if (sha256Hex(data) !== match[2]) digestOk = false
  }
  let workEntries = 0
  try {
    const entries = await readdir(workerWork)
    workEntries = entries.filter((name) => name !== '.platform-cas-cache').length
  } catch {
    workEntries = 0
  }
  return { objects, bytes, tmpFiles, workEntries, readonlyOk, digestOk, layoutValid }
}

export type PreviewCacheInspection = {
  files: number
  valid: number
  invalid: number
  states: Record<string, number>
  bytes: number
  sourceHashes: string[]
}

async function readJsonObject(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function previewEntryValid(
  match: RegExpExecArray | null,
  parsed: Record<string, unknown> | undefined,
  state: string,
): boolean {
  if (match === null || parsed === undefined || parsed.schemaVersion !== 1) return false
  if (parsed.scopeHash !== match[1] || parsed.sourceSha256 !== match[2]) return false
  return state === 'ready' || state === 'pending'
}

async function inspectPreviewFile(
  file: FileFact,
  states: Record<string, number>,
): Promise<{ valid: boolean; sourceHash?: string }> {
  const match = /^([0-9a-f]{64})\/([0-9a-f]{64})\.json$/u.exec(file.rel.split('\\').join('/'))
  const parsed = await readJsonObject(file.path)
  const state = typeof parsed?.state === 'string' ? parsed.state : 'unknown'
  states[state] = (states[state] ?? 0) + 1
  return {
    valid: previewEntryValid(match, parsed, state),
    ...(match?.[2] === undefined ? {} : { sourceHash: match[2] }),
  }
}

export async function inspectPreviewCache(root: string): Promise<PreviewCacheInspection> {
  const files = await walkFiles(root)
  const states: Record<string, number> = {}
  const sourceHashes: string[] = []
  let valid = 0
  let invalid = 0
  let bytes = 0
  for (const file of files) {
    bytes += file.size
    const inspected = await inspectPreviewFile(file, states)
    if (inspected.valid) {
      valid += 1
      if (inspected.sourceHash !== undefined) sourceHashes.push(inspected.sourceHash)
    } else {
      invalid += 1
    }
  }
  return { files: files.length, valid, invalid, states, bytes, sourceHashes }
}

export async function countFilesUnder(root: string): Promise<number> {
  return (await walkFiles(root)).length
}
