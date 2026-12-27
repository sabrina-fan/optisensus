import type {
  AuthorizationStatus,
  CoverSource,
  GalleryAuthorization,
  GalleryBindingSnapshot,
  GalleryClipView,
  GalleryCover,
  GalleryEntryView,
  GalleryLibrary,
  GalleryPreview,
  GalleryStyle,
  GalleryTaskItemView,
  GalleryTaskSummaryView,
  GalleryTaskView,
  GalleryTemplateCore,
  GalleryTemplateView,
  PreviewSource,
} from './gallery-model.ts'

type Rec = Record<string, unknown>

const LIBRARIES: readonly GalleryLibrary[] = [
  'local',
  'opus',
  'hat9',
  'showreel',
  'studio',
  'shotcraft',
  'prompts',
  'hyperframes',
  'code',
  'juzu',
  'hub',
  'catalog',
]
const COVER_SOURCES: readonly CoverSource[] = ['illustration', 'source', 'catalog', 'hub-example']
const PREVIEW_SOURCES: readonly PreviewSource[] = [
  'adapted',
  'hub-example',
  'source',
  'native',
  'official',
  'catalog',
]
const AUTH_STATUSES: readonly AuthorizationStatus[] = ['authorized', 'unauthorized', 'expired']

function rec(value: unknown): Rec | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Rec) : undefined
}

function str(record: Rec, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

function nullableStr(record: Rec, key: string): string | null | undefined {
  const value = record[key]
  return value === null ? null : typeof value === 'string' ? value : undefined
}

function num(record: Rec, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function bool(record: Rec, key: string): boolean | undefined {
  const value = record[key]
  return typeof value === 'boolean' ? value : undefined
}

function strings<K extends string>(record: Rec, keys: readonly K[]): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const key of keys) {
    const value = str(record, key)
    if (value === undefined) return undefined
    result[key] = value
  }
  return result
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && options.includes(value as T)
}

function parseAuthorization(value: unknown): GalleryAuthorization | undefined {
  const record = rec(value)
  if (!record) return undefined
  const status = record.status
  const scope = str(record, 'scope')
  const licenseId = nullableStr(record, 'licenseId')
  const expiresAt = nullableStr(record, 'expiresAt')
  if (!isOneOf(status, AUTH_STATUSES) || scope === undefined || licenseId === undefined) return undefined
  if (expiresAt === undefined) return undefined
  return { status, scope, licenseId, expiresAt }
}

function parseCoverLike<T extends CoverSource | PreviewSource>(value: unknown, sources: readonly T[]) {
  const record = rec(value)
  if (!record) return undefined
  const source = record.source
  const label = str(record, 'label')
  if (!isOneOf(source, sources) || label === undefined) return undefined
  return { source, label }
}

function parseCover(value: unknown): GalleryCover | undefined {
  return parseCoverLike(value, COVER_SOURCES)
}

function parsePreview(value: unknown): GalleryPreview | null | undefined {
  if (value === null) return null
  return parseCoverLike(value, PREVIEW_SOURCES)
}

function parseStyle(value: unknown): GalleryStyle | undefined {
  const record = rec(value)
  if (!record) return undefined
  const entryId = nullableStr(record, 'entryId')
  const kind = record.kind
  const library = record.library
  const text = strings(record, ['name', 'family', 'note'] as const)
  if (entryId === undefined || !text || !isOneOf(kind, ['style', 'effect', 'reference', 'engine'] as const))
    return undefined
  if (!isOneOf(library, LIBRARIES)) return undefined
  return { entryId, library, kind, ...text }
}

function parseEntrySource(
  record: Rec,
): Pick<GalleryEntryView, 'library' | 'kind' | 'coverSource' | 'previewSource'> | undefined {
  const library = record.library
  const kind = record.kind
  const coverSource = record.coverSource
  const previewSource = nullableStr(record, 'previewSource')
  if (!isOneOf(library, LIBRARIES) || !isOneOf(kind, ['style', 'effect', 'reference', 'engine'] as const))
    return undefined
  if (!isOneOf(coverSource, COVER_SOURCES) || previewSource === undefined) return undefined
  if (previewSource !== null && !isOneOf(previewSource, PREVIEW_SOURCES)) return undefined
  return { library, kind, coverSource, previewSource }
}

function parseEntryFlags(
  record: Rec,
): Pick<GalleryEntryView, 'authorizationActive' | 'referenceAllowed' | 'styleBindable'> | undefined {
  const authorizationActive = bool(record, 'authorizationActive')
  const referenceAllowed = bool(record, 'referenceAllowed')
  const styleBindable = bool(record, 'styleBindable')
  if (authorizationActive === undefined || referenceAllowed === undefined || styleBindable === undefined) {
    return undefined
  }
  return { authorizationActive, referenceAllowed, styleBindable }
}

function parseEntry(value: unknown): GalleryEntryView | undefined {
  const record = rec(value)
  if (!record) return undefined
  const text = strings(record, ['entryId', 'name', 'family', 'note', 'createdAt', 'updatedAt'] as const)
  const source = parseEntrySource(record)
  const authorization = parseAuthorization(record.authorization)
  const cover = parseCover(record.cover)
  const preview = parsePreview(record.preview)
  const flags = parseEntryFlags(record)
  if (!text || !source || !authorization || !cover || preview === undefined || !flags) return undefined
  return { ...text, ...source, cover, preview, authorization, ...flags }
}

function parseTemplateCore(record: Rec): GalleryTemplateCore | undefined {
  const text = strings(record, ['templateId', 'name', 'snapshotHash'] as const)
  const version = num(record, 'version')
  const style = parseStyle(record.style)
  const cover = parseCover(record.cover)
  const preview = parsePreview(record.preview)
  const authorization = parseAuthorization(record.authorization)
  if (!text || version === undefined || !style || !cover || preview === undefined || !authorization)
    return undefined
  if (record.kind !== 'editing-style' || record.workbench !== 'cy') return undefined
  return {
    ...text,
    version,
    kind: 'editing-style',
    workbench: 'cy',
    style,
    cover,
    preview,
    authorization,
  }
}

function parseTemplateView(value: unknown): GalleryTemplateView | undefined {
  const record = rec(value)
  if (!record) return undefined
  const core = parseTemplateCore(record)
  const status = record.status
  const latestVersion = num(record, 'latestVersion')
  if (!core || !isOneOf(status, ['active', 'retired'] as const) || latestVersion === undefined)
    return undefined
  return { ...core, status, latestVersion }
}

function parseClip(value: unknown): GalleryClipView | undefined {
  const record = rec(value)
  if (!record) return undefined
  const text = strings(record, ['clipId', 'projectId', 'title', 'createdAt', 'updatedAt'] as const)
  const version = num(record, 'version')
  const status = record.status
  const authorization = parseAuthorization(record.authorization)
  const flags = ['authorizationActive', 'referenceAllowed'].map((key) => bool(record, key))
  if (!text || version === undefined || !authorization) return undefined
  if (!isOneOf(status, ['ready', 'deleted'] as const) || flags.some((flag) => flag === undefined))
    return undefined
  return {
    ...text,
    version,
    status,
    authorization,
    authorizationActive: flags[0] as boolean,
    referenceAllowed: flags[1] as boolean,
  }
}

function parseEntryBinding(
  record: Rec,
  kind: 'gallery-reference' | 'gallery-style',
): GalleryBindingSnapshot | undefined {
  const text = strings(record, ['entryId', 'name', 'family'] as const)
  const library = record.library
  const cover = parseCover(record.cover)
  const preview = parsePreview(record.preview)
  const authorization = parseAuthorization(record.authorization)
  if (!text || !isOneOf(library, LIBRARIES) || !cover || preview === undefined || !authorization)
    return undefined
  return { kind, ...text, library, cover, preview, authorization }
}

function parseClipBinding(record: Rec): GalleryBindingSnapshot | undefined {
  const text = strings(record, ['clipId', 'title'] as const)
  const version = num(record, 'version')
  const authorization = parseAuthorization(record.authorization)
  if (!text || version === undefined || !authorization) return undefined
  return { kind: 'history-footage', ...text, version, authorization }
}

function parseBinding(value: unknown): GalleryBindingSnapshot | undefined {
  const record = rec(value)
  if (!record) return undefined
  if (record.kind === 'none') return { kind: 'none' }
  if (record.kind === 'gallery-reference' || record.kind === 'gallery-style') {
    return parseEntryBinding(record, record.kind)
  }
  if (record.kind === 'history-footage') return parseClipBinding(record)
  return undefined
}

function parseTaskItem(value: unknown): GalleryTaskItemView | undefined {
  const record = rec(value)
  if (!record) return undefined
  const text = strings(record, ['itemKey', 'label'] as const)
  const position = num(record, 'position')
  const binding = parseBinding(record.binding)
  if (!text || position === undefined || !binding) return undefined
  return { ...text, position, binding }
}

function parseTask(value: unknown): GalleryTaskView | undefined {
  const record = rec(value)
  if (!record) return undefined
  const text = strings(record, ['taskId', 'projectId', 'title', 'createdAt'] as const)
  const templateRecord = rec(record.template)
  const template = templateRecord ? parseTemplateCore(templateRecord) : undefined
  if (!text || !template || !Array.isArray(record.items)) return undefined
  const items: GalleryTaskItemView[] = []
  for (const raw of record.items) {
    const item = parseTaskItem(raw)
    if (!item) return undefined
    items.push(item)
  }
  return { ...text, template, items }
}

function parseTaskSummary(value: unknown): GalleryTaskSummaryView | undefined {
  const record = rec(value)
  if (!record) return undefined
  const text = strings(record, [
    'taskId',
    'projectId',
    'title',
    'templateId',
    'templateName',
    'createdAt',
  ] as const)
  const templateVersion = num(record, 'templateVersion')
  if (!text || templateVersion === undefined) return undefined
  return { ...text, templateVersion }
}

function parseObjectList<T>(
  payload: unknown,
  key: string,
  parser: (value: unknown) => T | undefined,
): T[] | undefined {
  const body = rec(payload)
  if (!body || body.status !== 'ok' || !Array.isArray(body[key])) return undefined
  const result: T[] = []
  for (const raw of body[key] as unknown[]) {
    const parsed = parser(raw)
    if (!parsed) return undefined
    result.push(parsed)
  }
  return result
}

function parseSingle<T>(
  payload: unknown,
  key: string,
  parser: (value: unknown) => T | undefined,
): T | undefined {
  const body = rec(payload)
  if (!body || body.status !== 'ok') return undefined
  return parser(body[key])
}

export function parseEntries(payload: unknown): GalleryEntryView[] | undefined {
  return parseObjectList(payload, 'entries', parseEntry)
}

export function parseTemplates(payload: unknown): GalleryTemplateView[] | undefined {
  return parseObjectList(payload, 'templates', parseTemplateView)
}

export function parseTemplate(payload: unknown): GalleryTemplateView | undefined {
  return parseSingle(payload, 'template', parseTemplateView)
}

export function parseClips(payload: unknown): GalleryClipView[] | undefined {
  return parseObjectList(payload, 'clips', parseClip)
}

export function parseClipResult(payload: unknown): GalleryClipView | undefined {
  return parseSingle(payload, 'clip', parseClip)
}

export function parseTaskResult(payload: unknown): GalleryTaskView | undefined {
  return parseSingle(payload, 'task', parseTask)
}

export function parseTaskList(payload: unknown): GalleryTaskSummaryView[] | undefined {
  return parseObjectList(payload, 'tasks', parseTaskSummary)
}
