import { relative, sep } from 'node:path'
import type { AdapterContext } from './adapter-types.ts'
import { referenceDigest } from './adapter-util.ts'
import type { CatalogFile } from './catalog-types.ts'
import { digestJson, isRecord, recordArray, safeFieldPath, sha256, type JsonRecord } from './util.ts'

export function logicalId(kind: string, id: string) {
  return kind + '-' + sha256(id)
}

function safeText(value: unknown): string {
  if (typeof value !== 'string' || value.length > 200000) return ''
  if (
    /(?:[a-z]{1,16}:\/\/|[a-z]:[\\/]|(?:^|[\s=:"(])[/\\]|\.\.[/\\]|[/\\](?:Users|home|private|var|tmp)[/\\]|\S@\S|(?:api[_-]?key|cookie|secret|token)\s*[:=]|bearer\s|password\s*[:=]|-----BEGIN|<script)/iu.test(
      value,
    )
  )
    return ''
  return value
}

function relativeName(value: unknown) {
  if (typeof value !== 'string' || !value || /[:\\?#\0]/u.test(value)) return ''
  return value.split('/').some((part) => !part || part === '.' || part === '..') ? '' : value
}

const media = new Set(['mp4', 'srt', 'mov', 'png', 'jpeg', 'jpg', 'webp', 'wav', 'mp3', 'm4a', 'aac', 'webm'])
const video = new Set(['mp4', 'mov', 'webm'])
const subtitle = new Set(['srt'])
const sidecars = [
  'transcript.json',
  'remotion/data.json',
  'plan.json',
  'edl.json',
  'book-sound.json',
  'book-sources.json',
  'source.json',
]

export function catalogOf(context: AdapterContext) {
  const { directory, files } = context.unit
  if (!directory) throw new Error('Missing CY directory')
  const entries = new Map<string, CatalogFile>()
  for (const file of files) {
    const name = relativeName(relative(directory, file.absolutePath).split(sep).join('/'))
    if (!name || file.rejectedCode || file.credentialBearing || entries.has(name))
      throw new Error('Invalid CY entry')
    entries.set(name, file)
  }
  return entries
}

type Entries = ReturnType<typeof catalogOf>

export function inventory(entries: Entries) {
  return Array.from(entries, ([name, file]) => ({
    key: sha256(name),
    digest: file.digest,
    bytes: file.bytes,
    extension: file.extension,
  })).sort((a, b) => a.key.localeCompare(b.key))
}

export type CyFile = ReturnType<typeof inventory>[number]

export function makeReader(context: AdapterContext, entries: Entries) {
  const mapped = new Set<string>()
  const missing = new Set<string>()
  const unmapped = new Set<string>()
  const assets = new Map<string, CyFile>()
  async function read(name: string) {
    const file = entries.get(name)
    if (!file || file.bytes > 16 * 1024 * 1024) return null
    const data = await context.artifacts.read({
      storageKind: 'raw',
      credentialBearing: false,
      bytes: file.bytes,
      digest: file.digest,
    })
    if (!data || data.length !== file.bytes || sha256(data) !== file.digest)
      throw new Error('CY archive mismatch')
    return data.toString('utf8')
  }
  async function json(name: string): Promise<unknown> {
    const raw = await read(name)
    if (raw === null) return null
    try {
      return JSON.parse(raw) as unknown
    } catch {
      unmapped.add(safeFieldPath(name.replaceAll('/', '.')))
      return null
    }
  }
  function link(value: unknown, prefix = '', allowed = media) {
    if (!value) return null
    const name = relativeName(value)
    const found = name && [prefix + name, name].find((path) => entries.has(path))
    const file = found ? entries.get(found) : null
    if (!file || !found || !allowed.has(file.extension)) {
      missing.add(referenceDigest(digestJson(value)))
      return null
    }
    const key = sha256(found)
    assets.set(key, { key, digest: file.digest, bytes: file.bytes, extension: file.extension })
    mapped.add(file.sourceKey)
    return key
  }
  return { read, json, link, mapped, missing, unmapped, assets, entries }
}

export type Reader = ReturnType<typeof makeReader>

function rows(value: unknown, fields: string[]) {
  return recordArray(value).map((row) => {
    const out: JsonRecord = {}
    for (const key of fields) {
      const v = row[key]
      if (typeof v === 'number' && Number.isFinite(v)) out[key] = v
      if (typeof v === 'boolean') out[key] = v
      if (typeof v === 'string') out[key] = safeText(v)
    }
    return out
  })
}

function timeline(data: JsonRecord, r: Reader, prefix: string) {
  const clips = recordArray(data.clips)
  return {
    ...rows([data], ['width', 'height', 'fps', 'frames'])[0],
    captions: rows(data.captions, ['from', 'to', 'text', 'keyword']),
    beats: rows(data.beats, ['frame', 'title']),
    spokenCaptions: rows(data.spokenCaptions, ['from', 'to', 'text']),
    clips: rows(clips, ['from', 'length', 'sourceFrame']).map((clip, i) => ({
      ...clip,
      asset: r.link(clips[i]?.file, prefix),
    })),
  }
}

function project(data: JsonRecord, r: Reader) {
  const edits = rows(data.edits, ['asset', 'from', 'to', 'hidden', 'instance', 'node', 'x', 'y'])
  const assets = recordArray(data.assets).map((row) => ({
    id: safeText(row.id),
    kind: safeText(row.kind),
    asset: r.link(r.entries.has('assets/' + relativeName(row.id)) ? row.id : row.name, 'assets/'),
  }))
  const exports = recordArray(data.exports).map((row) => ({
    revision: rows([row], ['revision'])[0]?.revision ?? null,
    asset: r.link(row.file, 'out/'),
  }))
  return {
    timeline: timeline(data, r, 'source/public/'),
    edits,
    assets,
    exports,
    original: r.link('original.mp4'),
    job: relation('cy-job', data.job),
    module: safeText(data.module),
    composition: safeText(data.composition),
    revision: rows([data], ['revision'])[0]?.revision ?? null,
  }
}

function relation(kind: string, value: unknown) {
  return typeof value === 'string' && value ? logicalId(kind, value) : null
}

function meaningful(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(meaningful)
  if (isRecord(value)) return Object.values(value).some(meaningful)
  return (
    typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.length > 0)
  )
}

function transcriptData(data: JsonRecord, render: JsonRecord) {
  const segments = recordArray(data.segments)
  const fields = ['text', 'start', 'end']
  const nested = segments.flatMap((segment) => recordArray(segment.words))
  const words = nested.length ? nested : (data.words ?? render.words)
  return { words: rows(words, fields), segments: rows(segments, fields) }
}

async function readSidecars(r: Reader) {
  const docs: Record<string, JsonRecord> = {}
  for (const name of sidecars) {
    const data = await r.json(name)
    const file = r.entries.get(name)
    if (!file) continue
    if (!isRecord(data) && !(name === 'book-sources.json' && Array.isArray(data))) {
      r.unmapped.add(safeFieldPath(name.replaceAll('/', '.')))
      continue
    }
    docs[name] = isRecord(data) ? data : { items: data }
  }
  return docs
}

async function jobData(r: Reader) {
  const docs = await readSidecars(r)
  const render = docs['remotion/data.json'] ?? {}
  const transcript = docs['transcript.json'] ?? {}
  const plan = docs['plan.json'] ?? {}
  const sound = docs['book-sound.json'] ?? {}
  const result = {
    timeline: timeline(render, r, 'remotion/public/'),
    ...transcriptData(transcript, render),
    keeps: rows(plan.keeps, ['start', 'end']),
    scenes: rows(plan.scenes, ['from', 'to', 'title', 'text', 'page']),
    ranges: rows(docs['edl.json']?.ranges, ['source', 'start', 'end', 'outputStart']),
    sound: rows(sound.cues, ['frame', 'start', 'end', 'duration', 'kind', 'label']),
    sources: rows(docs['book-sources.json']?.items, ['page', 'from', 'to', 'title']),
    source: rows([docs['source.json']], ['duration', 'width', 'height', 'language'])[0] ?? null,
  }
  recordSidecars(r, docs, result)
  return result
}

function recordSidecars(
  r: Reader,
  docs: Record<string, JsonRecord>,
  result: Awaited<ReturnType<typeof jobData>>,
) {
  const converted: Record<string, unknown> = {
    'transcript.json': transcriptData(docs['transcript.json'] ?? {}, {}),
    'remotion/data.json': result.timeline,
    'plan.json': [result.keeps, result.scenes],
    'edl.json': result.ranges,
    'book-sound.json': result.sound,
    'book-sources.json': result.sources,
    'source.json': result.source,
  }
  for (const name of Object.keys(docs)) {
    const file = r.entries.get(name)
    if (file && meaningful(converted[name])) r.mapped.add(file.sourceKey)
    else r.unmapped.add(safeFieldPath(name.replaceAll('/', '.')))
  }
}

async function manuscript(r: Reader, input: JsonRecord) {
  const name = relativeName(input.script)
  for (const path of [name && 'inputs/' + name, name, 'transcript.md']) {
    if (!path || !/\.(txt|md)$/iu.test(path)) continue
    if (path === 'transcript.md' && input.script) r.missing.add(referenceDigest(digestJson(input.script)))
    const file = r.entries.get(path)
    const text = safeText(await r.read(path))
    if (file && text) {
      r.mapped.add(file.sourceKey)
      return text
    }
  }
  if (input.script) r.missing.add(referenceDigest(digestJson(input.script)))
  return ''
}

async function job(data: JsonRecord, r: Reader) {
  const input = isRecord(data.input) ? data.input : {}
  const completed = data.status === 'done'
  const versions = Array.isArray(data.finalVersions) ? data.finalVersions : []
  const outputs = {
    video: r.link(data.final, '', video),
    subtitles: r.link(data.finalSrt, '', subtitle),
    versions: versions.map((v) => r.link(v, '', video)),
  }
  if (completed && !data.final) r.missing.add(referenceDigest('final'))
  return {
    ...(await jobData(r)),
    history: completed && outputs.video ? 'done' : 'archived',
    outputs,
    editorProject: relation('cy-studio-project', data.editorProject),
    manuscript: await manuscript(r, input),
    inputs: Object.fromEntries(
      ['audio', 'video', 'insert', 'reference'].map((key) => [key, r.link(input[key], 'inputs/')]),
    ),
    master: r.entries.has('master.srt') ? r.link('master.srt') : null,
  }
}

export async function extractContent(data: JsonRecord, r: Reader, isJob: boolean) {
  const keys = isJob
    ? ['status', 'editorProject', 'input', 'final', 'finalSrt', 'finalVersions']
    : [
        'job',
        'module',
        'composition',
        'revision',
        'edits',
        'assets',
        'exports',
        'width',
        'height',
        'fps',
        'frames',
        'captions',
        'clips',
        'beats',
        'spokenCaptions',
      ]
  const mapped = new Set(['id', 'title', 'bookId', ...keys])
  for (const key of Object.keys(data)) if (!mapped.has(key)) r.unmapped.add(safeFieldPath('manifest.' + key))
  const content = isJob ? await job(data, r) : project(data, r)
  return { title: safeText(data.title), book: relation('cy-book', data.bookId), ...content }
}
