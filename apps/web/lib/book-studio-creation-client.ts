import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type { StudioBookDetail } from './book-studio-client.ts'

export type CreationModeId = 'smart' | 'random' | 'pick' | 'follow' | 'free'

export type CreationBillingTerm = {
  unit: string
  estimateAmount: number
  multiplierNumerator: number
  multiplierDenominator: number
}

export type CreationBilling = {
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

export type CreationStyle = {
  id: string
  name: string
  layout: number
  layoutName: string
  tags: string[]
}

export type CreationMode = {
  id: CreationModeId
  label: string
  description: string
}

export type CreationRhythmCut = {
  fraction: number
  durationSeconds: number
  kind: string
}

export type CreationSource = {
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

export type CreationUnavailableSource = {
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
  bookId: string
  modes: CreationMode[]
  styles: CreationStyle[]
  layoutCount: number
  maxStyles: number
  sources: CreationSource[]
  unavailableSources: CreationUnavailableSource[]
  freeModels: CreationModel[]
  defaultFreeProfileKey: string | null
  freeModelsError?: { code: string; message: string }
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

export type CreationSandboxEvidence = {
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

function recordOf(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined
}

function invalidResponse(fallback: string): BookCreationApiError {
  return new BookCreationApiError('BOOK_CREATION_RESPONSE_INVALID', fallback, 502)
}

function parseBook(payload: JsonRecord, fallback: string): StudioBookDetail {
  const book = recordOf(payload.book)
  if (book === undefined || !Array.isArray(book.drafts) || !Array.isArray(book.ideas)) {
    throw invalidResponse(fallback)
  }
  return book as unknown as StudioBookDetail
}

function parseRun(value: unknown, fallback: string): CreationRun {
  const run = recordOf(value)
  if (
    run === undefined ||
    typeof run.id !== 'string' ||
    typeof run.mode !== 'string' ||
    typeof run.status !== 'string'
  ) {
    throw invalidResponse(fallback)
  }
  return run as unknown as CreationRun
}

function parseRuns(value: unknown, fallback: string): CreationRun[] {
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
    typeof catalog.maxStyles !== 'number'
  ) {
    throw invalidResponse('创作目录响应无效')
  }
  return {
    ...(catalog as unknown as CreationCatalog),
    runs: parseRuns(catalog.runs, '创作目录响应无效'),
  }
}

function parsePlan(value: unknown): CreationPlan {
  const plan = recordOf(value)
  if (
    plan === undefined ||
    typeof plan.mode !== 'string' ||
    typeof plan.styleId !== 'string' ||
    typeof plan.seed !== 'string'
  ) {
    throw invalidResponse('创作计划响应无效')
  }
  return plan as unknown as CreationPlan
}

async function requestCreation(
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

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function bookPath(base: string, bookId: string, suffix = ''): string {
  return `${base}/${encodeURIComponent(bookId)}${suffix}`
}

export async function getStudioCreationCatalog(base: string, bookId: string): Promise<CreationCatalog> {
  const payload = await requestCreation(bookPath(base, bookId, '/creation'), undefined, '创作目录加载失败')
  return parseCatalog(payload.creation)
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

export async function batchStudioCreation(
  base: string,
  bookId: string,
  body: unknown,
): Promise<{ book: StudioBookDetail; creations: CreationRun[] }> {
  const payload = await requestCreation(
    bookPath(base, bookId, '/creation/batch'),
    jsonInit('POST', body),
    '批量创作失败',
  )
  return {
    book: parseBook(payload, '批量创作响应无效'),
    creations: parseRuns(payload.creations, '批量创作响应无效'),
  }
}
