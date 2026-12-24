import { addError, addUnparseableField, type ImportContext } from './context.ts'
import { readJsonMember } from './json.ts'
import { buildMedia, sourceFilesFor, type MediaUsage } from './media.ts'
import { scanStructuredLocalPaths, sanitizeValue, sanitizedForDigest } from './security.ts'
import type { ParsedFormatProjects, ParsedImportProject } from './types.ts'
import {
  basenameOf,
  canonicalJson,
  formatVersionLabel,
  extensionOf,
  isNonEmptyString,
  isRecord,
  joinArchivePath,
  locationOf,
  mimeForFileName,
  relativePathIssue,
  sha256Hex,
} from './util.ts'

const TASK_FILE = 'task.json'
const JM_VERSION = 1
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv']
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp']
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac']

const ASSET_ROLES: Record<string, string[]> = {
  person: VIDEO_EXTENSIONS,
  voice: [...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS],
  benchmark: VIDEO_EXTENSIONS,
  scene_image: IMAGE_EXTENSIONS,
  wardrobe_image: IMAGE_EXTENSIONS,
  product_reference: [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS],
  location_reference: [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS],
}

export type JmManifestDetection = {
  manifest: string | null
  ambiguous: boolean
}

export function detectJmManifest(members: Map<string, Buffer>): JmManifestDetection {
  const candidates = [...members.keys()].filter(
    (path) => path === TASK_FILE || path.endsWith(`/${TASK_FILE}`),
  )
  if (candidates.length === 0) return { manifest: null, ambiguous: false }
  const depthOf = (path: string): number => path.split('/').length
  const shallowest = Math.min(...candidates.map(depthOf))
  const shallow = candidates.filter((path) => depthOf(path) === shallowest)
  if (shallow.length === 1) return { manifest: shallow[0] ?? null, ambiguous: false }
  return { manifest: null, ambiguous: true }
}

function prefixOf(manifest: string): string {
  return manifest === TASK_FILE ? '' : manifest.slice(0, manifest.length - TASK_FILE.length)
}

function parseAssetUsage(
  ctx: ImportContext,
  key: string,
  value: unknown,
  manifest: string,
  prefix: string,
): MediaUsage | null {
  const locator = locationOf(manifest, `assets.${key}`)
  const allowed = ASSET_ROLES[key]
  if (allowed === undefined) {
    addUnparseableField(ctx, locator, `不支持的素材角色：${key}`)
    return null
  }
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') {
    addUnparseableField(ctx, locator, '素材引用必须是字符串')
    return null
  }
  const issue = relativePathIssue(value)
  if (issue !== null) {
    addError(ctx, issue, '素材路径越界或非法', locator)
    return null
  }
  const extension = extensionOf(value)
  if (!allowed.includes(extension)) {
    addUnparseableField(ctx, locator, `不支持的素材文件类型：${extension || '无扩展名'}`)
    return null
  }
  return {
    member: joinArchivePath(prefix, value),
    field: locator,
    purpose: 'reference',
    role: `asset:${key}`,
    referencedBy: 'assets',
    displayName: basenameOf(value),
    mimeType: mimeForFileName(value),
  }
}

function collectAssetUsages(
  ctx: ImportContext,
  raw: Record<string, unknown>,
  manifest: string,
  prefix: string,
): MediaUsage[] {
  const assets = raw.assets
  if (assets === undefined || assets === null) return []
  if (!isRecord(assets)) {
    addUnparseableField(ctx, locationOf(manifest, 'assets'), '素材映射必须是对象')
    return []
  }
  const usages: MediaUsage[] = []
  for (const [key, value] of Object.entries(assets)) {
    const usage = parseAssetUsage(ctx, key, value, manifest, prefix)
    if (usage !== null) usages.push(usage)
  }
  return usages
}

function collectSegmentUsages(
  ctx: ImportContext,
  raw: Record<string, unknown>,
  manifest: string,
  prefix: string,
): MediaUsage[] {
  const segments = raw.segments
  if (segments === undefined || segments === null) return []
  if (!Array.isArray(segments)) {
    addUnparseableField(ctx, locationOf(manifest, 'segments'), '分段列表必须是数组')
    return []
  }
  const usages: MediaUsage[] = []
  segments.forEach((segment, index) => {
    const segmentSuffix = `segments[${index}]`
    if (!isRecord(segment)) {
      addUnparseableField(ctx, locationOf(manifest, segmentSuffix), '分段条目必须是对象')
      return
    }
    const file = segment.file
    if (file === null || file === undefined || file === '') return
    const locator = locationOf(manifest, `${segmentSuffix}.file`)
    if (typeof file !== 'string') {
      addUnparseableField(ctx, locator, '分段媒体文件名无效')
      return
    }
    const issue = relativePathIssue(file)
    if (issue !== null) {
      addError(ctx, issue, '分段媒体路径越界或非法', locator)
      return
    }
    if (!VIDEO_EXTENSIONS.includes(extensionOf(file))) {
      addUnparseableField(ctx, locator, '不支持的分段媒体文件类型')
      return
    }
    usages.push({
      member: joinArchivePath(prefix, file),
      field: locator,
      purpose: 'source',
      role: 'segment',
      referencedBy: `segment:${index}`,
      displayName: basenameOf(file),
      mimeType: mimeForFileName(file),
    })
  })
  return usages
}

function collectOutputUsage(
  ctx: ImportContext,
  raw: Record<string, unknown>,
  manifest: string,
  prefix: string,
): MediaUsage[] {
  const output = raw.output
  if (output === null || output === undefined || output === '') return []
  const locator = locationOf(manifest, 'output')
  if (typeof output !== 'string') {
    addUnparseableField(ctx, locator, '输出文件名无效')
    return []
  }
  const issue = relativePathIssue(output)
  if (issue !== null) {
    addError(ctx, issue, '输出文件路径越界或非法', locator)
    return []
  }
  if (!VIDEO_EXTENSIONS.includes(extensionOf(output))) {
    addUnparseableField(ctx, locator, '不支持的输出媒体文件类型')
    return []
  }
  return [
    {
      member: joinArchivePath(prefix, output),
      field: locator,
      purpose: 'output',
      role: 'output',
      referencedBy: 'output',
      displayName: basenameOf(output),
      mimeType: mimeForFileName(output),
    },
  ]
}

function parseJmProject(
  ctx: ImportContext,
  raw: Record<string, unknown>,
  manifest: string,
  prefix: string,
): ParsedImportProject | null {
  const id = raw.id
  if (typeof id !== 'string' || !/^[a-fA-F0-9]{12}$/u.test(id)) {
    addUnparseableField(ctx, locationOf(manifest, 'id'), '任务 id 无效')
    return null
  }
  const trimmedName = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (trimmedName.length === 0 || trimmedName.length > 200) {
    addUnparseableField(ctx, locationOf(manifest, 'name'), '任务名称无效')
  }
  const sourceVersion = isNonEmptyString(raw.updated)
    ? raw.updated
    : isNonEmptyString(raw.created)
      ? raw.created
      : null
  if (sourceVersion === null) {
    addUnparseableField(ctx, locationOf(manifest, 'updated'), '任务版本时间无效')
    return null
  }
  const usages = [
    ...collectAssetUsages(ctx, raw, manifest, prefix),
    ...collectSegmentUsages(ctx, raw, manifest, prefix),
    ...collectOutputUsage(ctx, raw, manifest, prefix),
  ]
  const { media, references } = buildMedia(ctx, id, usages)
  const sourceFiles = sourceFilesFor(ctx, new Set([manifest]))
  const snapshot = sanitizeValue(raw, ctx, manifest, '')
  return {
    sourceId: id,
    sourceVersion,
    sourceDigest: sha256Hex(canonicalJson(sanitizedForDigest({ task: raw, files: sourceFiles }))),
    name: trimmedName || id,
    snapshot,
    media,
    references,
    sourceFiles,
  }
}

export function parseJmTaskArchive(ctx: ImportContext, manifest: string): ParsedFormatProjects {
  const raw = readJsonMember(ctx, manifest)
  if (raw === undefined) return { version: null, projects: [] }
  if (!isRecord(raw)) {
    addUnparseableField(ctx, manifest, '任务数据必须是 JSON 对象')
    return { version: null, projects: [] }
  }
  if (raw.formatVersion !== undefined && raw.formatVersion !== JM_VERSION) {
    addError(
      ctx,
      'UNSUPPORTED_VERSION',
      `不支持的即梦工作台任务版本：${formatVersionLabel(raw.formatVersion)}`,
      locationOf(manifest, 'formatVersion'),
    )
    return { version: typeof raw.formatVersion === 'number' ? raw.formatVersion : null, projects: [] }
  }
  scanStructuredLocalPaths(raw, ctx, manifest)
  const project = parseJmProject(ctx, raw, manifest, prefixOf(manifest))
  return { version: JM_VERSION, projects: project === null ? [] : [project] }
}
