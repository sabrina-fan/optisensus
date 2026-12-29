import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  buildCanvasArchiveZip,
  MAX_CANVAS_ARCHIVE_BYTES,
  type CanvasArchiveZipEntry,
} from '../canvas-archive-zip.ts'
import type { Adapter, AdapterContext, AdapterResult } from './adapter-types.ts'
import { fileOf } from './adapter-types.ts'
import { fileOutcomes, preservedResult, referenceDigest, safeErrorCode } from './adapter-util.ts'
import { runIcAdapter } from './ic-adapter.ts'
import { withLargeArchive, type LargeArchive } from './ic-large-members.ts'
import { ownerNamespaceFor } from './types.ts'
import { isRecord, sha256, sourceKeyOf, type JsonRecord } from './util.ts'

const manifestName = 'projects.json'
type Part = { index: number; entry: unknown; header: JsonRecord; archive: LargeArchive }
async function importPart(context: AdapterContext, part: Part, bytes: Buffer) {
  const file = fileOf(context.unit)
  const { workspaceId } = context.scope
  const seed = JSON.stringify([workspaceId, ownerNamespaceFor(context.scope, 'ic'), file.digest, part.index])
  const folder = await mkdtemp(join(context.paths.objectStoreDir, 'ic-large-'))
  let result: AdapterResult
  let cleanupFailed = false
  try {
    const child = {
      ...file,
      absolutePath: join(folder, 'canvas.zip'),
      bytes: bytes.length,
      digest: sha256(bytes),
      sourceKey: sourceKeyOf('ic-large', seed),
    }
    await writeFile(child.absolutePath, bytes, { mode: 0o600, flag: 'wx' })
    result = await runIcAdapter({ ...context, unit: { ...context.unit, manifest: child, files: [child] } })
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 2 }).catch(() => {
      cleanupFailed = true
    })
  }
  // 清理失败也必须把已创建的目标交给批次账本。
  return cleanupFailed ? { ...result, reasonCodes: [...result.reasonCodes, 'TEMP_CLEANUP_FAILED'] } : result
}

function memberPath(row: unknown) {
  if (!isRecord(row) || typeof row.path !== 'string' || row.path === manifestName) return null
  return row.path
}

function counts(projects: readonly unknown[], remaining: Set<string>) {
  let source_media = 0
  let source_nodes = 0
  let source_connections = 0
  for (const entry of projects) {
    if (!isRecord(entry)) continue
    if (Array.isArray(entry.files)) {
      source_media += entry.files.length
      for (const file of entry.files) remaining.delete(memberPath(file) ?? '')
    }
    if (!isRecord(entry.project)) continue
    if (Array.isArray(entry.project.nodes)) source_nodes += entry.project.nodes.length
    if (Array.isArray(entry.project.connections)) source_connections += entry.project.connections.length
  }
  return { source_media, source_nodes, source_connections }
}

// 无压缩子包中每项有本地头、目录头及两份名称，另有 22 字节目录尾。
function packedSize(name: string, bytes: number) {
  return bytes + 30 + 46 + 2 * Buffer.byteLength(name)
}

function planFiles(files: readonly unknown[], archive: LargeArchive, manifestBytes: number) {
  const paths = new Set<string>()
  const missing: string[] = []
  const issues = new Set<string>()
  let total = 22 + packedSize(manifestName, manifestBytes)
  for (const row of files) {
    const path = memberPath(row)
    if (!path || paths.has(path)) {
      issues.add('INVALID_FILE')
      continue
    }
    paths.add(path)
    const member = archive.members.get(path)
    if (!member) {
      missing.push(referenceDigest(path))
      issues.add('MISSING_MEDIA')
      continue
    }
    if (member.bytes > MAX_CANVAS_ARCHIVE_BYTES) issues.add('MEMBER_TOO_LARGE')
    total += packedSize(path, member.bytes)
  }
  if (total > MAX_CANVAS_ARCHIVE_BYTES) issues.add('PROJECT_TOO_LARGE')
  return { paths, missing, issues }
}

async function convert(context: AdapterContext, part: Part): Promise<AdapterResult> {
  const { archive, entry, header } = part
  if (!isRecord(entry) || !isRecord(entry.project) || !Array.isArray(entry.files))
    return preservedResult({ unit: context.unit, reasonCodes: ['INVALID_PROJECT'] })
  const manifest = Buffer.from(JSON.stringify({ ...header, projects: [entry] }))
  const { paths, missing, issues } = planFiles(entry.files, archive, manifest.length)
  if (issues.size)
    return preservedResult({ unit: context.unit, reasonCodes: [...issues], missingReferenceDigests: missing })
  const entries: CanvasArchiveZipEntry[] = [{ name: manifestName, data: manifest }]
  for (const name of paths) {
    entries.push({ name, data: await archive.read(archive.members.get(name)!) })
  }
  return importPart(context, part, buildCanvasArchiveZip(entries))
}

function combine(
  context: AdapterContext,
  results: AdapterResult[],
  extra: string[],
  source: ReturnType<typeof counts>,
): AdapterResult {
  const file = fileOf(context.unit)
  const targets = results.flatMap((r) => r.targets)
  const mappings = results.flatMap((r, index) =>
    r.mappings.map((m) => ({
      ...m,
      sourceKey: file.sourceKey,
      reasonCodes: [...m.reasonCodes, 'IC_PROJECT_' + index],
    })),
  )
  const missing = results.flatMap((r) => r.missingReferenceDigests)
  const unmapped = results.flatMap((r, i) =>
    r.unmappedFields.map((f) => f.replace(/^projects\[0\]/u, 'projects[' + i + ']')),
  )
  const codes = results.flatMap((r, i) => r.reasonCodes.map((code) => 'IC_' + i + '_' + code))
  const complete =
    targets.length === results.length &&
    !extra.length &&
    !results.some((r) => r.reasonCodes.includes('TEMP_CLEANUP_FAILED'))
  const status = complete ? 'mapped' : 'rejected'
  if (extra.length) codes.push('IC_UNLISTED_MEMBERS')
  const sum = (key: string) =>
    results.reduce((n, r) => n + (r.status === 'mapped' ? (r.metrics[key] ?? 0) : 0), 0)
  return {
    status,
    targets,
    mappings,
    reasonCodes: codes,
    originalPreserved: true,
    fileOutcomes: fileOutcomes(context.unit, status, codes),
    missingReferenceDigests: missing,
    unmappedFields: [...unmapped, ...extra],
    metrics: {
      archives: 1,
      ...source,
      retained_media: source.source_media - sum('media'),
      retained_nodes: source.source_nodes - sum('nodes'),
      retained_connections: source.source_connections - sum('connections'),
      source_projects: results.length,
      projects: targets.length,
      retained_projects: results.length - targets.length,
      media: sum('media'),
      nodes: sum('nodes'),
      connections: sum('connections'),
      missing_media: missing.length,
      unlisted_members: extra.length,
    },
  }
}

async function split(context: AdapterContext, archive: LargeArchive) {
  const manifest = archive.members.get(manifestName)
  if (!manifest || manifest.bytes > MAX_CANVAS_ARCHIVE_BYTES)
    return preservedResult({ unit: context.unit, reasonCodes: ['IC_INVALID_MANIFEST'] })
  const data: unknown = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(await archive.read(manifest)),
  )
  if (
    !isRecord(data) ||
    data.app !== 'infinite-canvas' ||
    data.version !== 3 ||
    !Array.isArray(data.projects) ||
    !data.projects.length
  )
    return preservedResult({ unit: context.unit, reasonCodes: ['IC_INVALID_MANIFEST'] })
  const { projects, ...header } = data
  const remaining = new Set(archive.members.keys())
  const source = counts(projects, remaining)
  remaining.delete(manifestName)
  const results: AdapterResult[] = []
  for (const [index, entry] of projects.entries()) {
    try {
      results.push(await convert(context, { index, entry, header, archive }))
    } catch (error) {
      results.push(preservedResult({ unit: context.unit, reasonCodes: [safeErrorCode(error)] }))
    }
  }
  return combine(context, results, [...remaining].map(referenceDigest), source)
}

export const runIcLargeAdapter: Adapter = async (context) => {
  const file = fileOf(context.unit)
  if (context.unit.kind !== 'ic-zip' || file.bytes <= MAX_CANVAS_ARCHIVE_BYTES) return runIcAdapter(context)
  return withLargeArchive(file, (archive) => split(context, archive))
}
