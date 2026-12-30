import { isIdentifier } from '../access-policy.ts'
import {
  EDITOR_PAUSE_ANALYSIS_ID,
  EDITOR_PAUSE_CUT_ID,
  EDITOR_PAUSE_MAX_CUT_POINTS,
  type EditorPauseTrimRequest,
} from './pause-types.ts'
import {
  EDITOR_MAX_REPLACEMENTS,
  EDITOR_MAX_SUBTITLES,
  type EditorEndMode,
  type InitEditorInput,
  type InitTimelineInput,
  type ReplacementInput,
  type SaveEditorInput,
  type SaveTimelineInput,
  type SubtitleInput,
} from './types.ts'

type RecordValue = Record<string, unknown>

export type EditorParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

const IDENTITY_FIELDS = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'project_id',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
  'createdByUserId',
  'created_by_user_id',
])

const INIT_KEYS = ['source', 'width', 'height', 'fps', 'frameCount', 'subtitles', 'projectVersion']
const SAVE_KEYS = ['expectedRevision', 'replacements', 'subtitles', 'pauseTrim', 'projectVersion']
const PAUSE_TRIM_KEYS = ['enabled', 'analysisId', 'confirmedCutPointIds']
const SOURCE_KEYS = ['assetId', 'versionId']
const REPLACEMENT_KEYS = [
  'nodeId',
  'instance',
  'fromFrame',
  'toFrame',
  'assetId',
  'versionId',
  'x',
  'y',
  'sourceIn',
  'sourceFrames',
  'endMode',
]
const SUBTITLE_KEYS = ['id', 'fromFrame', 'toFrame', 'text']

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[],
): EditorParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const names = Object.keys(record)
  const extra = names.filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => IDENTITY_FIELDS.has(key)) }
  if (!required.every((key) => names.includes(key))) return { ok: false, tampered: false }
  return { ok: true, value: record }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isIdentifierField(value: unknown): value is string {
  return isIdentifier(value) && value.length <= 128
}

function isEndMode(value: unknown): value is EditorEndMode {
  return value === 'loop' || value === 'hold'
}

function textField(
  source: RecordValue,
  key: string,
  valid: (value: string) => boolean,
): EditorParseResult<string | undefined> {
  if (!Object.hasOwn(source, key) || source[key] === undefined) return { ok: true, value: undefined }
  const value = source[key]
  return typeof value === 'string' && valid(value) ? { ok: true, value } : { ok: false, tampered: false }
}

function parseIdAndVersion(source: RecordValue): EditorParseResult<{ assetId: string; versionId: string }> {
  const { assetId, versionId } = source
  if (!isIdentifierField(assetId) || !isIdentifierField(versionId)) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value: { assetId, versionId } }
}

function optionalInt(source: RecordValue, key: string): EditorParseResult<number | undefined> {
  if (!Object.hasOwn(source, key) || source[key] === undefined) return { ok: true, value: undefined }
  const value = source[key]
  return isSafeInt(value) ? { ok: true, value } : { ok: false, tampered: false }
}

function optionalFocus(source: RecordValue, key: 'x' | 'y'): EditorParseResult<number | undefined> {
  if (!Object.hasOwn(source, key) || source[key] === undefined) return { ok: true, value: undefined }
  const value = source[key]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value }
}

function optionalProjectVersion(source: RecordValue): EditorParseResult<number | undefined> {
  if (!Object.hasOwn(source, 'projectVersion') || source.projectVersion === undefined) {
    return { ok: true, value: undefined }
  }
  return isSafeInt(source.projectVersion) && source.projectVersion >= 1
    ? { ok: true, value: source.projectVersion }
    : { ok: false, tampered: false }
}

function parseOptionalText(
  source: RecordValue,
  key: string,
  maxLength: number,
): EditorParseResult<string | undefined> {
  return textField(source, key, (entry) => entry.length <= maxLength)
}

function parseOptionalEndMode(source: RecordValue): EditorParseResult<EditorEndMode | undefined> {
  if (!Object.hasOwn(source, 'endMode') || source.endMode === undefined) {
    return { ok: true, value: undefined }
  }
  return isEndMode(source.endMode) ? { ok: true, value: source.endMode } : { ok: false, tampered: false }
}

function parseReplacementTarget(
  source: RecordValue,
): EditorParseResult<Pick<ReplacementInput, 'fromFrame' | 'toFrame' | 'assetId' | 'versionId'>> {
  const target = parseIdAndVersion(source)
  if (!target.ok) return target
  const { fromFrame, toFrame } = source
  if (!isSafeInt(fromFrame) || !isSafeInt(toFrame)) return { ok: false, tampered: false }
  return {
    ok: true,
    value: {
      fromFrame,
      toFrame,
      assetId: target.value.assetId,
      versionId: target.value.versionId,
    },
  }
}

type ReplacementFields = Pick<
  ReplacementInput,
  'nodeId' | 'instance' | 'x' | 'y' | 'sourceIn' | 'sourceFrames'
>

function parseFocus(source: RecordValue): EditorParseResult<ReplacementFields> {
  const value: ReplacementFields = {}
  for (const key of ['x', 'y'] as const) {
    const field = optionalFocus(source, key)
    if (!field.ok) return field
    if (field.value !== undefined) value[key] = field.value
  }
  return { ok: true, value }
}

function parseReplacementFields(source: RecordValue): EditorParseResult<ReplacementFields> {
  const nodeId = parseOptionalText(source, 'nodeId', 64)
  if (!nodeId.ok) return nodeId
  const instance = parseOptionalText(source, 'instance', 64)
  if (!instance.ok) return instance
  const focus = parseFocus(source)
  if (!focus.ok) return focus
  const sourceIn = optionalInt(source, 'sourceIn')
  if (!sourceIn.ok) return sourceIn
  const sourceFrames = optionalInt(source, 'sourceFrames')
  if (!sourceFrames.ok) return sourceFrames
  const value: ReplacementFields = focus.value
  if (nodeId.value !== undefined) value.nodeId = nodeId.value
  if (instance.value !== undefined) value.instance = instance.value
  if (sourceIn.value !== undefined) value.sourceIn = sourceIn.value
  if (sourceFrames.value !== undefined) value.sourceFrames = sourceFrames.value
  return { ok: true, value }
}

function parseReplacementExtras(source: RecordValue): EditorParseResult<Partial<ReplacementInput>> {
  const fields = parseReplacementFields(source)
  if (!fields.ok) return fields
  const endMode = parseOptionalEndMode(source)
  if (!endMode.ok) return endMode
  const value: Partial<ReplacementInput> = { ...fields.value }
  if (endMode.value !== undefined) value.endMode = endMode.value
  return { ok: true, value }
}

function parseReplacement(value: unknown): EditorParseResult<ReplacementInput> {
  const parsed = allowedRecord(value, REPLACEMENT_KEYS, ['fromFrame', 'toFrame', 'assetId', 'versionId'])
  if (!parsed.ok) return parsed
  const target = parseReplacementTarget(parsed.value)
  if (!target.ok) return target
  const extras = parseReplacementExtras(parsed.value)
  if (!extras.ok) return extras
  return { ok: true, value: { ...target.value, ...extras.value } }
}

function parseSubtitle(value: unknown): EditorParseResult<SubtitleInput> {
  const parsed = allowedRecord(value, SUBTITLE_KEYS, ['fromFrame', 'toFrame', 'text'])
  if (!parsed.ok) return parsed
  const source = parsed.value
  const { fromFrame, toFrame, text } = source
  if (!isSafeInt(fromFrame) || !isSafeInt(toFrame) || typeof text !== 'string') {
    return { ok: false, tampered: false }
  }
  const id = parseOptionalText(source, 'id', 64)
  if (!id.ok) return id
  const result: SubtitleInput = { fromFrame, toFrame, text }
  if (id.value !== undefined) result.id = id.value
  return { ok: true, value: result }
}

function parseList<T>(
  value: unknown,
  max: number,
  item: (entry: unknown) => EditorParseResult<T>,
): EditorParseResult<T[]> {
  if (value === undefined) return { ok: true, value: [] }
  if (!Array.isArray(value) || value.length > max) return { ok: false, tampered: false }
  const result: T[] = []
  for (const entry of value) {
    const parsed = item(entry)
    if (!parsed.ok) return parsed
    result.push(parsed.value)
  }
  return { ok: true, value: result }
}

function parseSource(value: unknown): EditorParseResult<InitEditorInput['source']> {
  const parsed = allowedRecord(value, SOURCE_KEYS, SOURCE_KEYS)
  if (!parsed.ok) return parsed
  return parseIdAndVersion(parsed.value)
}

export function parseInitEditorBody(body: unknown): EditorParseResult<InitEditorInput> {
  const parsed = allowedRecord(body, INIT_KEYS, ['source', 'width', 'height', 'fps', 'frameCount'])
  if (!parsed.ok) return parsed
  const source = parsed.value
  const target = parseSource(source.source)
  if (!target.ok) return target
  const { width, height, fps, frameCount } = source
  if (!isSafeInt(width) || !isSafeInt(height) || !isSafeInt(frameCount)) {
    return { ok: false, tampered: false }
  }
  if (!isFiniteNumber(fps)) return { ok: false, tampered: false }
  const subtitles = parseList(source.subtitles, EDITOR_MAX_SUBTITLES, parseSubtitle)
  if (!subtitles.ok) return subtitles
  const projectVersion = optionalProjectVersion(source)
  if (!projectVersion.ok) return projectVersion
  const timeline: InitTimelineInput = { width, height, fps, frameCount, subtitles: subtitles.value }
  return {
    ok: true,
    value: {
      ...timeline,
      source: target.value,
      ...(projectVersion.value === undefined ? {} : { projectVersion: projectVersion.value }),
    },
  }
}

function parsePauseAnalysisId(value: unknown): EditorParseResult<string | undefined> {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string' || !EDITOR_PAUSE_ANALYSIS_ID.test(value)) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value }
}

function validPauseCutPointId(id: unknown): id is string {
  return typeof id === 'string' && EDITOR_PAUSE_CUT_ID.test(id)
}

function parsePauseCutPointIds(value: unknown): EditorParseResult<string[] | undefined> {
  if (value === undefined) return { ok: true, value: undefined }
  if (
    !Array.isArray(value) ||
    value.length > EDITOR_PAUSE_MAX_CUT_POINTS ||
    !value.every(validPauseCutPointId)
  ) {
    return { ok: false, tampered: false }
  }
  return { ok: true, value }
}

function parsePauseTrim(value: unknown): EditorParseResult<EditorPauseTrimRequest | undefined> {
  if (value === undefined) return { ok: true, value: undefined }
  const parsed = allowedRecord(value, PAUSE_TRIM_KEYS, ['enabled'])
  if (!parsed.ok) return parsed
  const source = parsed.value
  if (typeof source.enabled !== 'boolean') return { ok: false, tampered: false }
  const analysisId = parsePauseAnalysisId(source.analysisId)
  if (!analysisId.ok) return analysisId
  const confirmedCutPointIds = parsePauseCutPointIds(source.confirmedCutPointIds)
  if (!confirmedCutPointIds.ok) return confirmedCutPointIds
  const result: EditorPauseTrimRequest = { enabled: source.enabled }
  if (analysisId.value !== undefined) result.analysisId = analysisId.value
  if (confirmedCutPointIds.value !== undefined) result.confirmedCutPointIds = confirmedCutPointIds.value
  return { ok: true, value: result }
}

export function parseSaveEditorBody(body: unknown): EditorParseResult<SaveEditorInput> {
  const parsed = allowedRecord(body, SAVE_KEYS, ['expectedRevision', 'replacements', 'subtitles'])
  if (!parsed.ok) return parsed
  const source = parsed.value
  if (!isSafeInt(source.expectedRevision) || source.expectedRevision < 0) {
    return { ok: false, tampered: false }
  }
  const replacements = parseList(source.replacements, EDITOR_MAX_REPLACEMENTS, parseReplacement)
  if (!replacements.ok) return replacements
  const subtitles = parseList(source.subtitles, EDITOR_MAX_SUBTITLES, parseSubtitle)
  if (!subtitles.ok) return subtitles
  const pauseTrim = parsePauseTrim(source.pauseTrim)
  if (!pauseTrim.ok) return pauseTrim
  const projectVersion = optionalProjectVersion(source)
  if (!projectVersion.ok) return projectVersion
  const timeline: SaveTimelineInput = { replacements: replacements.value, subtitles: subtitles.value }
  const result: SaveEditorInput = { ...timeline, expectedRevision: source.expectedRevision }
  if (pauseTrim.value !== undefined) result.pauseTrim = pauseTrim.value
  if (projectVersion.value !== undefined) result.projectVersion = projectVersion.value
  return { ok: true, value: result }
}

export function parsePauseAnalysisBody(body: unknown): EditorParseResult<Record<string, never>> {
  if (body === undefined) return { ok: true, value: {} }
  const parsed = allowedRecord(body, [], [])
  if (!parsed.ok) return parsed
  return { ok: true, value: {} }
}
