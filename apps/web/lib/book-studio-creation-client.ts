import { isSoundCatalog, type CreationSoundCatalogStatus } from './cy-cc0-catalog.ts'
export type { CreationSoundCatalogStatus } from './cy-cc0-catalog.ts'
import type { Cny } from './cny.ts'
import { usageAmount } from './usage-amount.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type { StudioBookDetail } from './book-studio-client.ts'

export type CreationModeId = 'smart' | 'random' | 'pick' | 'follow' | 'free'

export type CreationBillingTerm = {
  unit: string
  estimateAmount?: number | null
  estimateAmountCny?: Cny | null
  multiplierNumerator: number
  multiplierDenominator: number
}

export type CreationBilling = {
  status?: 'priced' | 'unmetered' | 'blocked' | 'usage_only'
  taskKind: string
  operation: string
  model: string
  pricingRuleId: string | null
  pricingRuleVersion: number | null
  terms: CreationBillingTerm[]
  description: string
  digest: string
}

export type CreationModel = {
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  configVersion: number
  capabilities: string[]
  available: boolean
  unavailableReason: string | null
  authorization: {
    state: string
    authorized: boolean
    expiresAt: string | null
  }
  billing?: CreationBilling
}

type CreationStyle = {
  library?: string
  id: string
  name: string
  layout: number
  layoutName: string
  tags: string[]
}

type CreationMode = {
  id: CreationModeId
  label: string
  description: string
}

type CreationRhythmCut = {
  fraction: number
  durationSeconds: number
  kind: string
}

type CreationSource = {
  exportId: string
  draftId: string
  draftTitle?: string
  title: string
  styleId: string
  styleName: string
  layout: number
  layoutName: string
  rhythm: CreationRhythmCut[]
  summary?: Record<string, unknown>
  file?: string
  created?: string
  duration?: number
  frames?: number
  fps?: number
  sha256?: string
}

type CreationUnavailableSource = {
  exportId: string
  draftId: string
  draftTitle?: string
  title: string
  file?: string
  reason: string
}

export type CreationConfirmation = {
  id: string
  digest: string
  createdAt?: string
  confirmedAt: string | null
  confirmedByUserId?: string | null
}

export type CreationRun = {
  id: string
  bookId: string
  draftId: string
  kind: 'single' | 'batch'
  mode: CreationModeId
  status: 'awaiting-confirmation' | 'completed' | 'failed'
  batchId: string | null
  batchIndex: number | null
  request: JsonRecord
  plan: JsonRecord
  model: CreationModel | null
  billing: CreationBilling | null
  confirmation: CreationConfirmation | null
  render: JsonRecord | null
  styleId: string | null
  layoutOption: number | null
  sourceExportId: string | null
  draftExportId: string | null
  errorCode: string | null
  createdAt: string
  updatedAt: string
  version: number
}

export type CreationCatalog = {
  cc0Preview?: boolean
  soundCatalog?: CreationSoundCatalogStatus
  bookId: string
  modes: CreationMode[]
  styles: CreationStyle[]
  layoutCount: number
  effectCount?: number
  maxStyles: number
  sources: CreationSource[]
  unavailableSources: CreationUnavailableSource[]
  freeModels: CreationModel[]
  defaultFreeProfileKey: string | null
  freeModelsError?: { code: string; message: string }
  latestBatchId?: string | null
  runs: CreationRun[]
}

export type CreationPlan = {
  mode: CreationModeId
  styleId: string
  styleName: string
  layout: number
  layoutName: string
  reason: string
  seed: string
  request: JsonRecord
  brief?: string
  styleIds?: string[]
  batchId?: string
  batchIndex?: number
  source?: CreationSource
  ranking?: { styleId: string; score: number }[]
  bookId?: string
  draftId?: string
  model?: CreationModel
  billing?: CreationBilling
}

type CreationSandboxEvidence = {
  sandboxProfile?: string
  frames?: number
  durationSeconds?: number
  width?: number
  height?: number
  fps?: number
  blockedRequests?: number
  scratchCleaned?: boolean
  publishableFiles?: number
  envKeys?: string[]
  plan?: Record<string, unknown>
  chromium?: Record<string, unknown>
}

export type CreationFreeMeta = {
  model?: CreationModel
  billing?: CreationBilling
  confirmation?: CreationConfirmation
  invocationId?: string
  usage?: Record<string, unknown>
  output?: { name?: string; concept?: string }
  ast?: {
    fingerprint?: string
    digest?: string
    bytes?: number
    nodes?: number
    exports?: string[]
  }
  sandbox?: CreationSandboxEvidence
  artifact?: Record<string, unknown>
}

export type CreationExportMeta = {
  motionCount?: number
  motionIds?: string[]
  motionNames?: string[]
  runId: string
  mode: CreationModeId
  styleId: string
  styleName: string
  layout: number
  layoutName: string
  reason: string
  seed: string
  brief?: string
  batchId?: string | null
  batchIndex?: number | null
  rhythm: CreationRhythmCut[]
  summary?: Record<string, unknown>
  source?: CreationSource
  free?: CreationFreeMeta
}

export class BookCreationApiError extends Error {
  override readonly name = 'BookCreationApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function recordOf(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined
}

export function invalidResponse(fallback: string): BookCreationApiError {
  return new BookCreationApiError('BOOK_CREATION_RESPONSE_INVALID', fallback, 502)
}

export function parseBook(payload: JsonRecord, fallback: string): StudioBookDetail {
  const book = recordOf(payload.book)
  if (book === undefined || !Array.isArray(book.drafts) || !Array.isArray(book.ideas)) {
    throw invalidResponse(fallback)
  }
  return book as unknown as StudioBookDetail
}

function validBilling(raw: unknown) {
  if (raw == null) return true
  const billing = recordOf(raw)
  if (!billing || !Array.isArray(billing.terms)) return false
  return billing.terms.every((term: unknown) => {
    const row = recordOf(term)
    return row && typeof row.unit === 'string' && usageAmount(row, 'estimateAmount') !== undefined
  })
}

function parseRun(value: unknown, fallback: string): CreationRun {
  const run = recordOf(value)
  if (
    run === undefined ||
    !validBilling(run.billing) ||
    typeof run.id !== 'string' ||
    typeof run.mode !== 'string' ||
    typeof run.status !== 'string'
  ) {
    throw invalidResponse(fallback)
  }
  return run as unknown as CreationRun
}

export function parseRuns(value: unknown, fallback: string): CreationRun[] {
  if (!Array.isArray(value)) throw invalidResponse(fallback)
  return value.map((entry) => parseRun(entry, fallback))
}

function parseCatalog(value: unknown): CreationCatalog {
  const catalog = recordOf(value)
  if (
    catalog === undefined ||
    !Array.isArray(catalog.modes) ||
    !Array.isArray(catalog.styles) ||
    !Array.isArray(catalog.sources) ||
    !Array.isArray(catalog.unavailableSources) ||
    !Array.isArray(catalog.freeModels) ||
    !catalog.freeModels.every((model: unknown) => validBilling(recordOf(model)?.billing)) ||
    typeof catalog.maxStyles !== 'number'
  ) {
    throw invalidResponse('创作目录响应无效')
  }
  return {
    ...(catalog as unknown as CreationCatalog),
    ...(catalog.soundCatalog === undefined
      ? {}
      : { soundCatalog: parseSoundCatalog(catalog.soundCatalog, '创作目录响应无效') }),
    runs: parseRuns(catalog.runs, '创作目录响应无效'),
  }
}

function parseSoundCatalog(value: unknown, fallback: string): CreationSoundCatalogStatus {
  const status = recordOf(value)
  if (!status || !isSoundCatalog(status)) throw invalidResponse(fallback)
  return status
}
function parsePlan(value: unknown): CreationPlan {
  const plan = recordOf(value)
  if (
    plan === undefined ||
    !validBilling(plan.billing) ||
    typeof plan.mode !== 'string' ||
    typeof plan.styleId !== 'string' ||
    typeof plan.seed !== 'string'
  ) {
    throw invalidResponse('创作计划响应无效')
  }
  return plan as unknown as CreationPlan
}

export async function requestCreation(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'BOOK_CREATION_REQUEST_FAILED'
    throw new BookCreationApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw invalidResponse(fallback)
  return payload
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export function bookPath(base: string, bookId: string, suffix = ''): string {
  return `${base}/${encodeURIComponent(bookId)}${suffix}`
}

export async function getStudioCreationCatalog(base: string, bookId: string): Promise<CreationCatalog> {
  const payload = await requestCreation(bookPath(base, bookId, '/creation'), undefined, '创作目录加载失败')
  return parseCatalog(payload.creation)
}

export async function refreshStudioSoundCatalog(
  base: string,
  bookId: string,
): Promise<CreationSoundCatalogStatus> {
  const payload = await requestCreation(
    bookPath(base, bookId, '/creation/sound-catalog/refresh'),
    { method: 'POST', headers: { Accept: 'application/json' } },
    'CC0 音效目录刷新失败',
  )
  return parseSoundCatalog(payload.soundCatalog, 'CC0 音效目录响应无效')
}

export async function planStudioCreation(
  base: string,
  bookId: string,
  draftId: string,
  body: Record<string, unknown>,
): Promise<CreationPlan> {
  const payload = await requestCreation(
    bookPath(base, bookId, `/drafts/${encodeURIComponent(draftId)}/creation/plan`),
    jsonInit('POST', body),
    '创作计划生成失败',
  )
  return parsePlan(payload.plan)
}

export async function createStudioCreation(
  base: string,
  bookId: string,
  draftId: string,
  body: Record<string, unknown>,
): Promise<{ book: StudioBookDetail; creation: CreationRun }> {
  const payload = await requestCreation(
    bookPath(base, bookId, `/drafts/${encodeURIComponent(draftId)}/creation`),
    jsonInit('POST', body),
    '图书创作失败',
  )
  return {
    book: parseBook(payload, '图书创作响应无效'),
    creation: parseRun(payload.creation, '图书创作响应无效'),
  }
}

export async function confirmStudioCreation(
  base: string,
  bookId: string,
  runId: string,
  body: unknown,
): Promise<{ book: StudioBookDetail; creation: CreationRun }> {
  const payload = await requestCreation(
    bookPath(base, bookId, `/creation/runs/${encodeURIComponent(runId)}/confirm`),
    jsonInit('POST', body),
    '确认自由创作失败',
  )
  return {
    book: parseBook(payload, '确认自由创作响应无效'),
    creation: parseRun(payload.creation, '确认自由创作响应无效'),
  }
}

export async function removeStudioRun(base: string, bookId: string, run: CreationRun) {
  const result = await requestCreation(
    bookPath(base, bookId, `/creation/runs/${encodeURIComponent(run.id)}/remove`),
    jsonInit('POST', { confirmed: true, version: run.version }),
    '任务移除失败，请刷新后再试。',
  )
  if (result.status !== 'ok') throw new Error('无法确认移除结果，请刷新列表。')
}
