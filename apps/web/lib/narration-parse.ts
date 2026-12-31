import { parseLegacyTotals, totalKeys, type UsageTotals } from './usage-units.ts'
import { taskMoney, verifiedCurrency } from './jm-cny.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import { parseModelCapability } from './model-settings-parse.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
  isPositiveInt,
  isText,
  parseOptionalText,
  parseOptionalVersion,
} from './narration-parse-primitives.ts'
import { parseTaskSummary } from './narration-summary-parse.ts'
import { parsePaceProfile, parseTaskTiming } from './narration-timing-parse.ts'
import { parseShootingMode, parseTailFrameView } from './narration-prompt-parse.ts'
import { parseTourSettings, parseTourTaskSummary } from './narration-tour-types.ts'
import type {
  JmAuthorization,
  JmBudget,
  JmBudgetAccount,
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

function parseTaskTour(value: unknown): JmTask['tour_settings'] {
  if (value === undefined || value === null) return null
  return parseTourSettings(value) ?? null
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
  const profile = parsePaceProfile(record.pace_profile ?? null)
  if (!authorization || !media || !header || profile === undefined) return undefined
  return { ...header, authorization, media, pace_profile: profile }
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

function isAccountTotals(totals: UsageTotals<number | null>): totals is UsageTotals {
  return totalKeys.every((key) => totals[key] !== null)
}

function parseBudgetAccount(value: unknown): JmBudgetAccount | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const totals = parseLegacyTotals(record)
  if (
    !totals ||
    !isAccountTotals(totals) ||
    !isNonEmptyText(record.model, 128) ||
    !isNonEmptyText(record.unit, 64) ||
    !isPositiveInt(record.version) ||
    !isNonEmptyText(record.updatedAt, 64)
  ) {
    return undefined
  }
  return {
    ...totals,
    ...verifiedCurrency(record, Object.keys(totals)),
    model: record.model,
    unit: record.unit,
    version: record.version,
    updatedAt: record.updatedAt,
  }
}

function parseBudget(value: unknown): JmBudget | undefined {
  const record = asRecord(value)
  if (!record || !Array.isArray(record.accounts)) return undefined
  const totals = parseLegacyTotals(asRecord(record.totals))
  if (!totals) return undefined
  const accounts: JmBudgetAccount[] = []
  for (const item of record.accounts) {
    const account = parseBudgetAccount(item)
    if (!account) return undefined
    accounts.push(account)
  }
  return { totals, accounts }
}

function videoCapabilities(item: unknown) {
  const resolutions = asRecord(asRecord(item)?.generation)?.resolutions
  if (resolutions === undefined) return {}
  if (
    !Array.isArray(resolutions) ||
    !resolutions.every((r): r is string => typeof r === 'string' && /^[1-9][0-9]{0,3}p$/u.test(r))
  )
    return undefined
  return resolutions.length ? { generation: { resolutions } } : {}
}

export function parseModelsEnvelope(payload: unknown): JmModels | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !isNonEmptyText(body.purpose, 64)) return undefined
  if (!Array.isArray(body.models)) return undefined
  const models = []
  for (const item of body.models) {
    const model = parseModelCapability(item)
    const video = videoCapabilities(item)
    if (!model || !video) return undefined
    models.push({ ...model, ...video })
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
    (record.credit_budget == null || isPositiveInt(record.credit_budget)) &&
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

function parseTaskRoundFields(record: JsonRecord): Pick<JmTask, 'round_number' | 'round_key'> | undefined {
  const roundNumber = record.round_number === undefined ? 1 : parsePositiveIntValue(record.round_number)
  const roundKey = record.round_key === undefined ? 'r1' : parseNonEmptyTextValue(record.round_key, 128)
  if (roundNumber === undefined || roundKey === undefined) return undefined
  return { round_number: roundNumber, round_key: roundKey }
}

function parseTaskCoreOptional(record: JsonRecord) {
  const libraryId = parseOptionalText(record.libraryId, 128)
  const libraryName = parseOptionalText(record.libraryName, 200)
  const materialRevision = parseOptionalText(record.materialRevision, 128)
  const modelProfileKey = parseOptionalText(record.modelProfileKey, 128)
  const modelConfigVersion = parseOptionalVersion(record.modelConfigVersion)
  const modelParameters = asRecord(record.modelParameters)
  const round = parseTaskRoundFields(record)
  if (
    libraryId === undefined ||
    libraryName === undefined ||
    materialRevision === undefined ||
    modelProfileKey === undefined ||
    modelConfigVersion === undefined ||
    !modelParameters ||
    !round
  ) {
    return undefined
  }
  return {
    libraryId,
    libraryName,
    materialRevision,
    modelProfileKey,
    modelConfigVersion,
    modelParameters,
    ...round,
  }
}

function parsePositiveIntValue(value: unknown): number | undefined {
  return isPositiveInt(value) ? value : undefined
}

function parseNonEmptyTextValue(value: unknown, max: number): string | undefined {
  return isNonEmptyText(value, max) ? value : undefined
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
    ...taskMoney(record),
    budget: record.budget as number,
    credit_budget: isPositiveInt(record.credit_budget) ? record.credit_budget : null,
    spent: record.spent as number,
    ...optional,
    version: record.version as number,
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
  }
}

function parseTaskStyle(
  record: Record<string, unknown>,
): Pick<JmTask, 'shooting_mode' | 'wardrobe' | 'tail_frame'> | undefined {
  const shootingMode = parseShootingMode(record.shooting_mode)
  const wardrobe =
    record.wardrobe === undefined ? '' : isText(record.wardrobe, 4000) ? record.wardrobe : undefined
  const tailFrame = parseTailFrameView(record.tail_frame)
  if (!shootingMode || wardrobe === undefined || tailFrame === undefined) return undefined
  return { shooting_mode: shootingMode, wardrobe, tail_frame: tailFrame }
}

function parseTaskMediaBundle(record: Record<string, unknown>): JmTask['media'] | undefined {
  const mediaRecord = asRecord(record.media)
  if (!mediaRecord) return undefined
  const person = parseNullableTaskMedia(mediaRecord.person)
  const voice = parseNullableTaskMedia(mediaRecord.voice)
  if (person === undefined || voice === undefined) return undefined
  return { person, voice }
}

function parseTaskParts(record: Record<string, unknown>) {
  const core = parseTaskCore(record)
  const timing = parseTaskTiming(record)
  const style = parseTaskStyle(record)
  const media = parseTaskMediaBundle(record)
  if (!core || !timing || !style || !media || !Array.isArray(record.segments)) return undefined
  return { core, timing, style, media }
}

function tourSettingsValid(raw: unknown, parsed: JmTask['tour_settings']): boolean {
  return raw === undefined || raw === null || parsed !== null
}

function parseTask(value: unknown): JmTask | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const parts = parseTaskParts(record)
  if (!parts) return undefined
  const tourSettings = parseTaskTour(record.tour_settings)
  if (!tourSettingsValid(record.tour_settings, tourSettings)) return undefined
  const segments = record.segments as JmTask['segments']
  return {
    ...parts.core,
    ...parts.timing,
    ...parts.style,
    segments,
    tour_settings: tourSettings,
    tour: parseTourTaskSummary(record.tour, segments.length),
    media: parts.media,
  }
}

export function parseTaskEnvelope(payload: unknown): JmTask | undefined {
  const body = asRecord(payload)
  return body?.status === 'ok' ? parseTask(body.task) : undefined
}

export { parseTask }

export function parseTaskValue(value: unknown): JmTask | undefined {
  return parseTask(value)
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
