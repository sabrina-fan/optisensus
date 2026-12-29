import { addError, addUnparseableField, type ImportContext } from './context.ts'
import { readJsonMember } from './json.ts'
import { buildMedia, sourceFilesFor, type MediaUsage } from './media.ts'
import { scanStructuredLocalPaths, sanitizeValue, sanitizedForDigest } from './security.ts'
import type { ParsedFormatProjects, ParsedImportProject } from './types.ts'
import {
  basenameOf,
  canonicalJson,
  formatVersionLabel,
  isNonEmptyString,
  isPositiveInteger,
  isRecord,
  locationOf,
  mimeForFileName,
  relativePathIssue,
  sha256Hex,
} from './util.ts'

const MANIFEST = 'project/data.json'
const CY_VERSION = 1
const LEGACY_AUDIO = 'project/public/audio'

export function redactCyLocalPaths(ctx: ImportContext): void {
  for (const path of ctx.localPaths) path.value = '[REDACTED]'
  for (const finding of ctx.findings) {
    if (finding.code === 'LOCAL_PATH') finding.message = '包含本机绝对路径：[REDACTED]'
  }
}

function audioMember(ctx: ImportContext, name: string, locator: string): string | null {
  const named = 'project/public/' + name
  if (!ctx.members.has(named) || named === LEGACY_AUDIO) return LEGACY_AUDIO
  if (ctx.members.has(LEGACY_AUDIO)) {
    addError(ctx, 'AMBIGUOUS_MEDIA', '同时存在清单音频和旧版音频成员', locator)
    return null
  }
  if (!mimeForFileName(name).startsWith('audio/')) {
    addUnparseableField(ctx, locator, '成员不是支持的音频类型')
    return null
  }
  return named
}

function cyAudioUsage(ctx: ImportContext, raw: Record<string, unknown>): MediaUsage | null {
  const audio = raw.audio
  const locator = locationOf(MANIFEST, 'audio')
  if (!isNonEmptyString(audio)) {
    addUnparseableField(ctx, locator, '音频文件名无效')
    return null
  }
  const issue = relativePathIssue(audio) ?? (/[:?#]/u.test(audio) ? 'PATH_INVALID' : null)
  if (issue !== null) {
    addError(ctx, issue, '音频文件名路径越界或非法', locator)
    return null
  }
  const name = basenameOf(audio)
  const member = audioMember(ctx, name, locator)
  if (member === null) return null
  return {
    member,
    field: locator,
    purpose: 'reference',
    role: 'audio',
    referencedBy: 'audio',
    displayName: name,
    mimeType: mimeForFileName(audio),
    category: 'audio',
  }
}

function cyCoverUsage(ctx: ImportContext, raw: Record<string, unknown>): MediaUsage | null {
  const page = raw.coverPage
  const locator = locationOf(MANIFEST, 'coverPage')
  if (!isPositiveInteger(page)) {
    addUnparseableField(ctx, locator, '封面页码无效')
    return null
  }
  const name = `page-${page}.jpg`
  return {
    member: `project/public/${name}`,
    field: locator,
    purpose: 'cover',
    role: 'cover',
    referencedBy: 'coverPage',
    displayName: name,
    mimeType: 'image/jpeg',
    category: 'image',
  }
}

function collectCySceneUsages(ctx: ImportContext, raw: Record<string, unknown>, usages: MediaUsage[]): void {
  const scenes = raw.scenes
  if (!Array.isArray(scenes)) {
    addUnparseableField(ctx, locationOf(MANIFEST, 'scenes'), '场景列表必须是数组')
    return
  }
  scenes.forEach((scene, index) => {
    const sceneSuffix = `scenes[${index}]`
    if (!isRecord(scene)) {
      addUnparseableField(ctx, locationOf(MANIFEST, sceneSuffix), '场景条目必须是对象')
      return
    }
    const locator = locationOf(MANIFEST, `${sceneSuffix}.page`)
    if (!isPositiveInteger(scene.page)) {
      addUnparseableField(ctx, locator, '场景页码无效')
      return
    }
    const name = `page-${scene.page}.jpg`
    usages.push({
      member: `project/public/${name}`,
      field: locator,
      purpose: 'source',
      role: 'scene',
      referencedBy: isNonEmptyString(scene.id) ? scene.id : `scene-${index}`,
      displayName: name,
      mimeType: 'image/jpeg',
      category: 'image',
    })
  })
}

function buildCyProject(
  ctx: ImportContext,
  raw: Record<string, unknown>,
  title: string,
): ParsedImportProject {
  const usages: MediaUsage[] = []
  const audio = cyAudioUsage(ctx, raw)
  if (audio !== null) usages.push(audio)
  const cover = cyCoverUsage(ctx, raw)
  if (cover !== null) usages.push(cover)
  collectCySceneUsages(ctx, raw, usages)
  const { media, references } = buildMedia(ctx, title, usages)
  const sourceFiles = sourceFilesFor(ctx, new Set([MANIFEST]))
  const snapshot = sanitizeValue(raw, ctx, MANIFEST, '')
  const sourceVersion = sha256Hex(canonicalJson(sanitizedForDigest(raw)))
  return {
    sourceId: title,
    sourceVersion,
    sourceDigest: sha256Hex(canonicalJson(sanitizedForDigest({ data: raw, files: sourceFiles }))),
    name: title,
    snapshot,
    media,
    references,
    sourceFiles,
  }
}

export function parseCyBookArchive(ctx: ImportContext): ParsedFormatProjects {
  const raw = readJsonMember(ctx, MANIFEST)
  if (raw === undefined) return { version: null, projects: [] }
  if (!isRecord(raw)) {
    addUnparseableField(ctx, MANIFEST, '工程数据必须是 JSON 对象')
    return { version: null, projects: [] }
  }
  if (raw.formatVersion !== undefined && raw.formatVersion !== CY_VERSION) {
    addError(
      ctx,
      'UNSUPPORTED_VERSION',
      `不支持的 CY·Studio 工程版本：${formatVersionLabel(raw.formatVersion)}`,
      locationOf(MANIFEST, 'formatVersion'),
    )
    return { version: typeof raw.formatVersion === 'number' ? raw.formatVersion : null, projects: [] }
  }
  scanStructuredLocalPaths(raw, ctx, MANIFEST)
  const trimmedTitle = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (trimmedTitle.length === 0 || trimmedTitle.length > 200) {
    addUnparseableField(ctx, locationOf(MANIFEST, 'title'), '项目标题无效')
    return { version: CY_VERSION, projects: [] }
  }
  return { version: CY_VERSION, projects: [buildCyProject(ctx, raw, trimmedTitle)] }
}
