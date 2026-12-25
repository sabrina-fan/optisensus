import { asRecord, type JsonRecord } from './identity-client.ts'
import { parseModelCapability } from './model-settings-parse.ts'
import type {
  JmAuthorization,
  JmBudget,
  JmBudgetAccount,
  JmBudgetTotals,
  JmGenerateResult,
  JmLibraries,
  JmLibrary,
  JmMedia,
  JmModels,
  JmRole,
  JmTask,
  JmTaskMedia,
  JmTaskSummary,
} from './narration-types.ts'

export { parseErrorEnvelope } from './model-settings-envelopes.ts'

function isText(value: unknown, max = 200): value is string {
  return typeof value === 'string' && value.length <= max
}

function isNonEmptyText(value: unknown, max = 200): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseRole(value: unknown): JmRole | undefined {
  return value === 'person' || value === 'voice' ? value : undefined
}

function parseAllowedProjects(value: unknown): JmAuthorization['allowedProjects'] | undefined {
  if (value === 'all') return 'all'
  if (!Array.isArray(value)) return undefined
  if (!value.every((item) => isNonEmptyText(item, 128))) return undefined
  return value as string[]
}

function parseNullableNonEmptyText(value: unknown, max: number): string | null | undefined {
  if (value === null) return null
  return isNonEmptyText(value, max) ? value : undefined
}

function parseAuthorization(value: unknown): JmAuthorization | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const allowedProjects = parseAllowedProjects(record.allowedProjects)
  const externalTransmission =
    typeof record.externalTransmission === 'boolean' ? record.externalTransmission : undefined
  const validUntil = parseNullableNonEmptyText(record.validUntil, 64)
  if (allowedProjects === undefined || externalTransmission === undefined || validUntil === undefined) {
    return undefined
  }
  return { allowedProjects, externalTransmission, validUntil }
}

function parseMedia(value: unknown): JmMedia | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const role = parseRole(record.role)
  if (!role || !isNonEmptyText(record.fileName, 255) || !isNonEmptyText(record.contentType, 128)) {
    return undefined
  }
  if (!isNonNegativeInt(record.byteSize) || !isNonEmptyText(record.sha256, 128)) return undefined
  if (!isNonEmptyText(record.createdAt, 64) || !isNonEmptyText(record.updatedAt, 64)) return undefined
  return {
    role,
    fileName: record.fileName,
    contentType: record.contentType,
    byteSize: record.byteSize,
    sha256: record.sha256,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function parseNullableMedia(value: unknown): JmMedia | null | undefined {
  return value === null ? null : parseMedia(value)
}

function parseMediaPair(value: unknown): { person: JmMedia | null; voice: JmMedia | null } | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const person = parseNullableMedia(record.person)
  const voice = parseNullableMedia(record.voice)
  if (person === undefined || voice === undefined) return undefined
  return { person, voice }
}

function parseLibraryHeader(record: JsonRecord) {
  if (!isNonEmptyText(record.id, 128) || !isNonEmptyText(record.name, 200)) return undefined
  if (!isNonEmptyText(record.purpose, 64) || !isNonNegativeInt(record.assetRevision)) return undefined
  if (typeof record.ready !== 'boolean') return undefined
  if (!isNonEmptyText(record.createdAt, 64) || !isNonEmptyText(record.updatedAt, 64)) return undefined
  return {
    id: record.id,
    name: record.name,
    purpose: record.purpose,
    assetRevision: record.assetRevision,
    ready: record.ready,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function parseLibrary(value: unknown): JmLibrary | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const authorization = parseAuthorization(record.authorization)
  const media = parseMediaPair(record.media)
  const header = parseLibraryHeader(record)
  if (!authorization || !media || !header) return undefined
  return { ...header, authorization, media }
}

export function parseLibrariesEnvelope(payload: unknown): JmLibraries | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const defaultLibraryId =
    body.defaultLibraryId === null
      ? null
      : isNonEmptyText(body.defaultLibraryId, 128)
        ? body.defaultLibraryId
        : undefined
  if (defaultLibraryId === undefined || !Array.isArray(body.libraries)) return undefined
  const libraries: JmLibrary[] = []
  for (const item of body.libraries) {
    const library = parseLibrary(item)
    if (!library) return undefined
    libraries.push(library)
  }
  return { defaultLibraryId, libraries }
}

function parseBudgetTotals(record: JsonRecord): JmBudgetTotals | undefined {
  const fields = [
    'limitAmount',
    'reservedAmount',
    'settledAmount',
    'reversedAmount',
    'availableAmount',
  ] as const
  for (const field of fields) {
    if (!isFiniteNumber(record[field])) return undefined
  }
  return {
    limitAmount: record.limitAmount as number,
    reservedAmount: record.reservedAmount as number,
    settledAmount: record.settledAmount as number,
    reversedAmount: record.reversedAmount as number,
    availableAmount: record.availableAmount as number,
  }
}

function parseBudgetAccount(value: unknown): JmBudgetAccount | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const totals = parseBudgetTotals(record)
  if (
    !totals ||
    !isNonEmptyText(record.model, 128) ||
    !isNonEmptyText(record.unit, 64) ||
    !isPositiveInt(record.version) ||
    !isNonEmptyText(record.updatedAt, 64)
  ) {
    return undefined
  }
  return {
    ...totals,
    model: record.model,
    unit: record.unit,
    version: record.version,
    updatedAt: record.updatedAt,
  }
}

function parseBudget(value: unknown): JmBudget | undefined {
  const record = asRecord(value)
  if (!record || !Array.isArray(record.accounts)) return undefined
  const totalsRecord = asRecord(record.totals)
  const totals = totalsRecord ? parseBudgetTotals(totalsRecord) : undefined
  if (!totals) return undefined
  const accounts: JmBudgetAccount[] = []
  for (const item of record.accounts) {
    const account = parseBudgetAccount(item)
    if (!account) return undefined
    accounts.push(account)
  }
  return { totals, accounts }
}

export function parseModelsEnvelope(payload: unknown): JmModels | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !isNonEmptyText(body.purpose, 64)) return undefined
  if (!Array.isArray(body.models)) return undefined
  const models = []
  for (const item of body.models) {
    const model = parseModelCapability(item)
    if (!model) return undefined
    models.push(model)
  }
  const budget = parseBudget(body.budget)
  return budget ? { purpose: body.purpose, models, budget } : undefined
}

function parseTaskMedia(value: unknown): JmTaskMedia | undefined {
  const media = parseMedia(value)
  const record = asRecord(value)
  if (!media || !record) return undefined
  if (
    !isNonEmptyText(record.sourceLibraryId, 128) ||
    !isNonEmptyText(record.sourceLibraryName, 200) ||
    !isNonNegativeInt(record.sourceLibraryRevision)
  ) {
    return undefined
  }
  return {
    ...media,
    sourceLibraryId: record.sourceLibraryId,
    sourceLibraryName: record.sourceLibraryName,
    sourceLibraryRevision: record.sourceLibraryRevision,
  }
}

function parseNullableTaskMedia(value: unknown): JmTaskMedia | null | undefined {
  return value === null ? null : parseTaskMedia(value)
}

function parseOptionalText(value: unknown, max: number): string | null | undefined {
  return value === null ? null : isText(value, max) ? value : undefined
}

function parseOptionalVersion(value: unknown): number | null | undefined {
  return value === null ? null : isPositiveInt(value) ? value : undefined
}

function isTaskCoreIdentity(record: JsonRecord): boolean {
  return (
    isNonEmptyText(record.id, 128) &&
    isNonEmptyText(record.projectId, 128) &&
    isNonEmptyText(record.name, 80) &&
    isNonEmptyText(record.kind, 64)
  )
}

function isTaskCoreContent(record: JsonRecord): boolean {
  return (
    isText(record.script, 200_000) &&
    isText(record.scene, 20_000) &&
    isFiniteNumber(record.speed) &&
    isNonNegativeNumber(record.budget) &&
    isNonNegativeNumber(record.spent)
  )
}

function isTaskCoreMeta(record: JsonRecord): boolean {
  return (
    isPositiveInt(record.version) &&
    isNonEmptyText(record.createdAt, 64) &&
    isNonEmptyText(record.updatedAt, 64)
  )
}

function parseTaskCoreOptional(record: JsonRecord) {
  const libraryId = parseOptionalText(record.libraryId, 128)
  const libraryName = parseOptionalText(record.libraryName, 200)
  const materialRevision = parseOptionalText(record.materialRevision, 128)
  const modelProfileKey = parseOptionalText(record.modelProfileKey, 128)
  const modelConfigVersion = parseOptionalVersion(record.modelConfigVersion)
  const modelParameters = asRecord(record.modelParameters)
  if (
    libraryId === undefined ||
    libraryName === undefined ||
    materialRevision === undefined ||
    modelProfileKey === undefined ||
    modelConfigVersion === undefined ||
    !modelParameters
  ) {
    return undefined
  }
  return { libraryId, libraryName, materialRevision, modelProfileKey, modelConfigVersion, modelParameters }
}

function parseTaskCore(record: JsonRecord) {
  if (!isTaskCoreIdentity(record) || !isTaskCoreContent(record) || !isTaskCoreMeta(record)) return undefined
  const optional = parseTaskCoreOptional(record)
  if (!optional) return undefined
  return {
    id: record.id as string,
    projectId: record.projectId as string,
    name: record.name as string,
    kind: record.kind as string,
    script: record.script as string,
    scene: record.scene as string,
    speed: record.speed as number,
    budget: record.budget as number,
    spent: record.spent as number,
    ...optional,
    version: record.version as number,
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
  }
}

function parseTask(value: unknown): JmTask | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const core = parseTaskCore(record)
  const mediaRecord = asRecord(record.media)
  const person = mediaRecord ? parseNullableTaskMedia(mediaRecord.person) : undefined
  const voice = mediaRecord ? parseNullableTaskMedia(mediaRecord.voice) : undefined
  if (!core || !Array.isArray(record.segments) || person === undefined || voice === undefined) {
    return undefined
  }
  return { ...core, segments: record.segments as Record<string, unknown>[], media: { person, voice } }
}

function isTaskSummaryIdentity(record: JsonRecord): boolean {
  return (
    isNonEmptyText(record.id, 128) &&
    isNonEmptyText(record.projectId, 128) &&
    isNonEmptyText(record.name, 80) &&
    isNonEmptyText(record.kind, 64) &&
    isNonNegativeInt(record.scriptLength) &&
    isNonNegativeInt(record.sceneLength)
  )
}

function isTaskSummaryNumbers(record: JsonRecord): boolean {
  return (
    isFiniteNumber(record.speed) &&
    isNonNegativeNumber(record.budget) &&
    isNonNegativeNumber(record.spent) &&
    isPositiveInt(record.version)
  )
}

function isTaskSummaryMedia(record: JsonRecord, media: JsonRecord): boolean {
  return (
    typeof media.person === 'boolean' &&
    typeof media.voice === 'boolean' &&
    isNonEmptyText(record.createdAt, 64) &&
    isNonEmptyText(record.updatedAt, 64)
  )
}

function parseTaskSummaryOptional(record: JsonRecord) {
  const libraryId = parseOptionalText(record.libraryId, 128)
  const libraryName = parseOptionalText(record.libraryName, 200)
  const modelProfileKey = parseOptionalText(record.modelProfileKey, 128)
  const modelConfigVersion = parseOptionalVersion(record.modelConfigVersion)
  if (
    libraryId === undefined ||
    libraryName === undefined ||
    modelProfileKey === undefined ||
    modelConfigVersion === undefined
  ) {
    return undefined
  }
  return { libraryId, libraryName, modelProfileKey, modelConfigVersion }
}

function parseTaskSummary(value: unknown): JmTaskSummary | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const mediaRecord = asRecord(record.media)
  const optional = parseTaskSummaryOptional(record)
  if (!mediaRecord || !optional) return undefined
  if (
    !isTaskSummaryIdentity(record) ||
    !isTaskSummaryNumbers(record) ||
    !isTaskSummaryMedia(record, mediaRecord)
  ) {
    return undefined
  }
  return {
    id: record.id as string,
    projectId: record.projectId as string,
    name: record.name as string,
    kind: record.kind as string,
    scriptLength: record.scriptLength as number,
    sceneLength: record.sceneLength as number,
    speed: record.speed as number,
    budget: record.budget as number,
    spent: record.spent as number,
    version: record.version as number,
    ...optional,
    media: { person: mediaRecord.person as boolean, voice: mediaRecord.voice as boolean },
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
  }
}

export function parseTaskEnvelope(payload: unknown): JmTask | undefined {
  const body = asRecord(payload)
  return body?.status === 'ok' ? parseTask(body.task) : undefined
}

export function parseTasksEnvelope(payload: unknown): JmTaskSummary[] | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !Array.isArray(body.tasks)) return undefined
  const tasks: JmTaskSummary[] = []
  for (const item of body.tasks) {
    const task = parseTaskSummary(item)
    if (!task) return undefined
    tasks.push(task)
  }
  return tasks
}

export function parseGenerateEnvelope(payload: unknown): JmGenerateResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || body.ready !== true || !isText(body.message, 500)) {
    return undefined
  }
  const task = parseTask(body.task)
  const model = parseModelCapability(body.model)
  return task && model ? { ready: true, task, model, message: body.message as string } : undefined
}
