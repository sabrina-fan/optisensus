import { addDigestMismatch, addError, addUnparseableField, type ImportContext } from './context.ts'
import { readJsonMember } from './json.ts'
import { buildMedia, sourceFilesFor, type MediaUsage } from './media.ts'
import { scanStructuredLocalPaths, sanitizeValue, sanitizedForDigest } from './security.ts'
import type { ParsedArchiveFile, ParsedFormatProjects, ParsedImportProject } from './types.ts'
import {
  basenameOf,
  canonicalJson,
  isIdentifierValue,
  isNonEmptyString,
  isRecord,
  isSha256Hex,
  isTimestampString,
  locationOf,
  normalizedMime,
  relativePathIssue,
  sha256Hex,
} from './util.ts'

const MANIFEST = 'projects.json'
const IC_VERSION = 3

type IcFile = {
  index: number
  storageKey: string
  path: string
  mimeType: string
  declaredBytes: number
  declaredSha256?: string
}

type IcFilesResult = {
  files: IcFile[]
  byStorageKey: Map<string, IcFile>
}

type IcFileIdentity = { storageKey: string; path: string }
type IcFileMeta = { mimeType: string; declaredBytes: number; declaredSha256: string | null }

function parseIcFileIdentity(
  ctx: ImportContext,
  raw: Record<string, unknown>,
  base: string,
  seenKeys: Set<string>,
  seenPaths: Set<string>,
): IcFileIdentity | null {
  const { storageKey, path } = raw
  if (!isNonEmptyString(storageKey) || storageKey.length > 200) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${base}.storageKey`), 'storageKey 无效')
    return null
  }
  if (!isNonEmptyString(path)) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${base}.path`), '文件路径无效')
    return null
  }
  const pathIssue = relativePathIssue(path)
  if (pathIssue !== null) {
    addError(ctx, pathIssue, '文件路径越界或非法', locationOf(MANIFEST, `${base}.path`))
    return null
  }
  if (seenKeys.has(storageKey) || seenPaths.has(path)) {
    addError(ctx, 'DUPLICATE_FILE_ENTRY', '工程清单包含重复文件条目', locationOf(MANIFEST, `${base}.path`))
    return null
  }
  return { storageKey, path }
}

function parseIcFileMeta(ctx: ImportContext, raw: Record<string, unknown>, base: string): IcFileMeta | null {
  const mimeType = typeof raw.mimeType === 'string' ? normalizedMime(raw.mimeType) : ''
  if (!mimeType) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${base}.mimeType`), '文件 MIME 类型无效')
    return null
  }
  const bytes = raw.bytes
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${base}.bytes`), '文件字节数无效')
    return null
  }
  if (raw.sha256 !== undefined && (typeof raw.sha256 !== 'string' || !isSha256Hex(raw.sha256))) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${base}.sha256`), '文件 SHA-256 摘要格式无效')
    return null
  }
  return {
    mimeType,
    declaredBytes: bytes,
    declaredSha256: typeof raw.sha256 === 'string' ? raw.sha256 : null,
  }
}

function validateIcFile(
  ctx: ImportContext,
  raw: unknown,
  baseSuffix: string,
  seenKeys: Set<string>,
  seenPaths: Set<string>,
): IcFile | null {
  const base = `${baseSuffix}.files`
  if (!isRecord(raw)) {
    addUnparseableField(ctx, locationOf(MANIFEST, base), '文件条目必须是对象')
    return null
  }
  const identity = parseIcFileIdentity(ctx, raw, base, seenKeys, seenPaths)
  if (identity === null) return null
  const meta = parseIcFileMeta(ctx, raw, base)
  if (meta === null) return null
  seenKeys.add(identity.storageKey)
  seenPaths.add(identity.path)
  return {
    index: -1,
    ...identity,
    mimeType: meta.mimeType,
    declaredBytes: meta.declaredBytes,
    ...(meta.declaredSha256 !== null ? { declaredSha256: meta.declaredSha256 } : {}),
  }
}

function parseIcFiles(ctx: ImportContext, rawFiles: unknown, baseSuffix: string): IcFilesResult {
  const base = `${baseSuffix}.files`
  if (!Array.isArray(rawFiles)) {
    addUnparseableField(ctx, locationOf(MANIFEST, base), '文件列表必须是数组')
    return { files: [], byStorageKey: new Map() }
  }
  const files: IcFile[] = []
  const byStorageKey = new Map<string, IcFile>()
  const seenKeys = new Set<string>()
  const seenPaths = new Set<string>()
  rawFiles.forEach((raw, index) => {
    const parsed = validateIcFile(ctx, raw, baseSuffix, seenKeys, seenPaths)
    if (parsed === null) return
    const withIndex = { ...parsed, index }
    files.push(withIndex)
    byStorageKey.set(withIndex.storageKey, withIndex)
    verifyIcFile(ctx, withIndex, baseSuffix)
  })
  return { files, byStorageKey }
}

function verifyIcFile(ctx: ImportContext, file: IcFile, baseSuffix: string): void {
  const data = ctx.members.get(file.path)
  if (data === undefined) return
  const fileBase = `${baseSuffix}.files[${file.index}]`
  if (data.length !== file.declaredBytes) {
    addError(
      ctx,
      'MEDIA_SIZE_MISMATCH',
      `媒体大小与声明不一致：${file.path}`,
      locationOf(MANIFEST, `${fileBase}.bytes`),
    )
  }
  if (file.declaredSha256 !== undefined) {
    const actual = sha256Hex(data)
    if (actual !== file.declaredSha256) {
      addDigestMismatch(ctx, {
        path: file.path,
        location: locationOf(MANIFEST, `${fileBase}.sha256`),
        expected: file.declaredSha256,
        actual,
      })
    }
  }
}

function isPositiveDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function validateIcNodeGeometry(ctx: ImportContext, node: Record<string, unknown>, locator: string): void {
  if (node.position !== undefined && !isRecord(node.position)) {
    addUnparseableField(ctx, `${locator}.position`, '节点位置无效')
  }
  if (node.width !== undefined && !isPositiveDimension(node.width)) {
    addUnparseableField(ctx, `${locator}.width`, '节点宽度无效')
  }
  if (node.height !== undefined && !isPositiveDimension(node.height)) {
    addUnparseableField(ctx, `${locator}.height`, '节点高度无效')
  }
  if (node.metadata !== undefined && !isRecord(node.metadata)) {
    addUnparseableField(ctx, `${locator}.metadata`, '节点元数据无效')
  }
}

function validateIcNode(ctx: ImportContext, node: unknown, locator: string): node is Record<string, unknown> {
  if (!isRecord(node)) {
    addUnparseableField(ctx, locator, '画布节点必须是对象')
    return false
  }
  if (!isNonEmptyString(node.id)) addUnparseableField(ctx, `${locator}.id`, '节点 id 无效')
  if (!isNonEmptyString(node.type)) addUnparseableField(ctx, `${locator}.type`, '节点类型无效')
  validateIcNodeGeometry(ctx, node, locator)
  return true
}

type IcStorageKeyMatch = {
  storageKey: string
  suffix: string
  role: string
  referencedBy: string
}

function collectStorageKeysIn(
  value: unknown,
  suffix: string,
  role: string,
  referencedBy: string,
  matches: IcStorageKeyMatch[],
): void {
  const visit = (entry: unknown, path: string, depth: number): void => {
    if (depth > 64) return
    if (Array.isArray(entry)) {
      entry.forEach((item, index) => visit(item, `${path}[${index}]`, depth + 1))
      return
    }
    if (!isRecord(entry)) return
    for (const [key, child] of Object.entries(entry)) {
      const childPath = `${path}.${key}`
      if (key === 'storageKey' && typeof child === 'string' && child.includes(':')) {
        matches.push({ storageKey: child, suffix: childPath, role, referencedBy })
      }
      visit(child, childPath, depth + 1)
    }
  }
  visit(value, suffix, 0)
}

function icUsageOfMatch(match: IcStorageKeyMatch, files: IcFilesResult, usedPaths: Set<string>): MediaUsage {
  const field = locationOf(MANIFEST, match.suffix)
  const file = files.byStorageKey.get(match.storageKey)
  if (file === undefined) {
    return {
      member: match.storageKey,
      field,
      purpose: 'reference',
      role: match.role,
      referencedBy: match.referencedBy,
      missing: true,
      missingReason: 'manifest_entry_missing',
      expectedPath: `storageKey:${match.storageKey}`,
      storageKey: match.storageKey,
    }
  }
  usedPaths.add(file.path)
  return {
    member: file.path,
    field,
    purpose: 'reference',
    role: match.role,
    referencedBy: match.referencedBy,
    mimeType: file.mimeType,
    displayName: basenameOf(file.path),
  }
}

function collectIcProjectUsages(
  ctx: ImportContext,
  rawProject: Record<string, unknown>,
  baseSuffix: string,
  files: IcFilesResult,
  usedPaths: Set<string>,
): MediaUsage[] {
  const projectSuffix = `${baseSuffix}.project`
  const nodes = rawProject.nodes
  if (nodes !== undefined && !Array.isArray(nodes)) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${projectSuffix}.nodes`), '节点列表必须是数组')
  }
  const matches: IcStorageKeyMatch[] = []
  if (Array.isArray(nodes)) {
    nodes.forEach((node, index) => {
      const nodeSuffix = `${projectSuffix}.nodes[${index}]`
      if (!validateIcNode(ctx, node, locationOf(MANIFEST, nodeSuffix))) return
      const role = isNonEmptyString(node.type) ? node.type : 'node'
      const referencedBy = isNonEmptyString(node.id) ? node.id : `node-${index}`
      collectStorageKeysIn(node, nodeSuffix, role, referencedBy, matches)
    })
  }
  const projectReferencedBy = isNonEmptyString(rawProject.id) ? rawProject.id : 'project'
  for (const [key, entry] of Object.entries(rawProject)) {
    if (key === 'nodes') continue
    collectStorageKeysIn(entry, `${projectSuffix}.${key}`, 'project', projectReferencedBy, matches)
  }
  return matches.map((match) => icUsageOfMatch(match, files, usedPaths))
}

function validateIcProjectHeader(
  ctx: ImportContext,
  project: Record<string, unknown>,
  projectSuffix: string,
): string {
  const trimmedTitle = typeof project.title === 'string' ? project.title.trim() : ''
  if (trimmedTitle.length === 0 || trimmedTitle.length > 200) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${projectSuffix}.title`), '项目标题无效')
  }
  if (!isTimestampString(project.createdAt)) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${projectSuffix}.createdAt`), '项目创建时间无效')
  }
  if (!isTimestampString(project.updatedAt)) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${projectSuffix}.updatedAt`), '项目更新时间无效')
  }
  return trimmedTitle
}

function icProjectVersion(project: Record<string, unknown>): string {
  const updatedAt = project.updatedAt
  if (isTimestampString(updatedAt)) return updatedAt
  const createdAt = project.createdAt
  if (isTimestampString(createdAt)) return createdAt
  return 'unknown'
}

function collectUnusedIcFiles(
  ctx: ImportContext,
  files: IcFilesResult,
  baseSuffix: string,
  usedPaths: Set<string>,
  usages: MediaUsage[],
): void {
  for (const file of files.files) {
    if (usedPaths.has(file.path)) continue
    usages.push({
      member: file.path,
      field: locationOf(MANIFEST, `${baseSuffix}.files[${file.index}]`),
      purpose: 'reference',
      role: 'file',
      referencedBy: 'files',
      mimeType: file.mimeType,
      displayName: basenameOf(file.path),
    })
  }
}

function archiveFilesOf(ctx: ImportContext, files: IcFilesResult): ParsedArchiveFile[] {
  const result: ParsedArchiveFile[] = []
  for (const file of files.files) {
    const data = ctx.members.get(file.path)
    if (data === undefined) continue
    result.push({
      storageKey: file.storageKey,
      path: file.path,
      mimeType: file.mimeType,
      bytes: data.length,
      sha256: sha256Hex(data),
    })
  }
  return result
}

function parseIcProject(ctx: ImportContext, raw: unknown, baseSuffix: string): ParsedImportProject | null {
  if (!isRecord(raw) || !isRecord(raw.project)) {
    addUnparseableField(ctx, locationOf(MANIFEST, baseSuffix), '项目条目必须包含 project 对象')
    return null
  }
  const project = raw.project
  const projectId = project.id
  if (!isNonEmptyString(projectId) || !isIdentifierValue(projectId)) {
    addUnparseableField(ctx, locationOf(MANIFEST, `${baseSuffix}.project.id`), '项目 id 无效')
    return null
  }
  const projectSuffix = `${baseSuffix}.project`
  const trimmedTitle = validateIcProjectHeader(ctx, project, projectSuffix)
  const files = parseIcFiles(ctx, raw.files, baseSuffix)
  const usedPaths = new Set<string>()
  const usages = collectIcProjectUsages(ctx, project, baseSuffix, files, usedPaths)
  collectUnusedIcFiles(ctx, files, baseSuffix, usedPaths, usages)
  const { media, references } = buildMedia(ctx, projectId, usages)
  const snapshot = sanitizeValue(project, ctx, MANIFEST, projectSuffix)
  const digestPayload = sanitizedForDigest({
    project,
    files: raw.files ?? [],
    media: media.map((item) => ({
      archiveMember: item.archiveMember,
      sha256: item.sha256,
      bytes: item.bytes,
      mimeType: item.mimeType,
    })),
  })
  return {
    sourceId: projectId,
    sourceVersion: icProjectVersion(project),
    sourceDigest: sha256Hex(canonicalJson(digestPayload)),
    name: trimmedTitle || projectId,
    snapshot,
    media,
    references,
    sourceFiles: sourceFilesFor(ctx, new Set([MANIFEST])),
    archiveFiles: archiveFilesOf(ctx, files),
  }
}

export function parseInfiniteCanvasArchive(ctx: ImportContext): ParsedFormatProjects {
  const raw = readJsonMember(ctx, MANIFEST)
  if (raw === undefined) return { version: null, projects: [] }
  if (!isRecord(raw)) {
    addUnparseableField(ctx, MANIFEST, '工程清单必须是 JSON 对象')
    return { version: null, projects: [] }
  }
  if (raw.app !== 'infinite-canvas') {
    addError(ctx, 'UNSUPPORTED_FORMAT', '不是 InfiniteCanvas 工程归档', locationOf(MANIFEST, 'app'))
    return { version: null, projects: [] }
  }
  if (raw.version !== IC_VERSION) {
    addError(
      ctx,
      'UNSUPPORTED_VERSION',
      `不支持的 InfiniteCanvas 工程版本：${String(raw.version)}`,
      locationOf(MANIFEST, 'version'),
    )
    return { version: typeof raw.version === 'number' ? raw.version : null, projects: [] }
  }
  if (raw.exportedAt !== undefined && !isTimestampString(raw.exportedAt)) {
    addUnparseableField(ctx, locationOf(MANIFEST, 'exportedAt'), '导出时间无效')
  }
  scanStructuredLocalPaths(raw, ctx, MANIFEST)
  if (!Array.isArray(raw.projects) || raw.projects.length === 0) {
    addUnparseableField(ctx, locationOf(MANIFEST, 'projects'), '工程清单缺少项目列表')
    return { version: IC_VERSION, projects: [] }
  }
  const projects: ParsedImportProject[] = []
  raw.projects.forEach((entry, index) => {
    const parsed = parseIcProject(ctx, entry, `projects[${index}]`)
    if (parsed !== null) projects.push(parsed)
  })
  return { version: IC_VERSION, projects }
}
