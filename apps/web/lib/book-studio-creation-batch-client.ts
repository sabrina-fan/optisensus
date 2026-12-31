import type { StudioBookDetail } from './book-studio-client.ts'
import type { JsonRecord } from './identity-client.ts'
import {
  bookPath,
  invalidResponse,
  jsonInit,
  parseBook,
  parseRuns,
  recordOf,
  requestCreation,
  type CreationModeId,
  type CreationRun,
} from './book-studio-creation-client.ts'

export type CreationPairingKind = 'audio' | 'script' | 'insert'

export type CreationPairingFile = {
  id: string
  name: string
  byteSize?: number
}

export type CreationPairingChoice = {
  audioId: string
  scriptId?: string | null
  insertId?: string | null
}

export type CreationPairingSide = {
  status: 'matched' | 'ambiguous' | 'none'
  source: 'auto' | 'explicit'
  fileId: string | null
  fileName: string | null
  candidates: CreationPairingFile[]
}

export type CreationPairingRow = {
  audioId: string
  audioName: string
  script: CreationPairingSide
  insert: CreationPairingSide
}

type CreationPairingRejection = {
  kind: CreationPairingKind
  id: string
  name: string
  reason: 'duplicate' | 'limit' | 'empty' | 'unsupported-format' | 'too-large'
}

export type CreationPairingResult = {
  maxItems: number
  rows: CreationPairingRow[]
  rejected: CreationPairingRejection[]
  unused: { scripts: CreationPairingFile[]; inserts: CreationPairingFile[] }
  counts: {
    accepted: number
    rejected: number
    scriptsPaired: number
    insertsPaired: number
    maxItems: number
  }
}

type CreationBatchEnroll = {
  status: 'skipped' | 'enrolled' | 'failed'
  projectId: string | null
  handoffId: string | null
  note: string | null
  reused: boolean
}

export type CreationBatchItem = {
  execution?: 'running' | 'stopping' | null
  index: number
  draftId: string
  mode: CreationModeId
  status: 'cancelled' | 'pending' | 'running' | 'completed' | 'failed' | 'awaiting-confirmation'
  runId: string | null
  styleId: string | null
  layoutOption: 0 | 1 | 2 | null
  exportId: string | null
  plan: JsonRecord | null
  request: JsonRecord
  errorCode: string | null
  errorMessage: string | null
  stage: string | null
  attempts: number
  enroll: CreationBatchEnroll | null
  startedAt: string | null
  finishedAt: string | null
}

export type CreationBatchSummary = {
  requestedConcurrency?: number
  effectiveConcurrency: number
  total: number
  completed: number
  failed: number
  awaitingConfirmation: number
  cancelled: number
  pending: number
  running: number
  enrolled: number
  enrollFailed: number
  retried: number
  elapsedMs: number
  updatedAt: string
  concurrency: {
    maxParallel: number
    peakActive: number
    peakQueued: number
    peakReservedBytes: number
    diskBudgetBytes: number
  }
  cas: Record<string, number> | null
}

export type CreationBatch = {
  id: string
  bookId: string
  status: 'running' | 'awaiting-confirmation' | 'completed' | 'partial' | 'failed'
  enroll: boolean
  requestDigest: string
  items: CreationBatchItem[]
  summary: CreationBatchSummary
  createdByUserId: string
  createdAt: string
  updatedAt: string
  version: number
}

export type CreationBatchStatus = {
  scheduler: Record<string, number>
  cas: Record<string, number>
  workRoot: string
  workTempFiles: number
}

export type CreationBatchResult = {
  book: StudioBookDetail
  creations: CreationRun[]
  batch: CreationBatch
}

function positiveLimit(value: unknown, fallback: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw invalidResponse(fallback)
  return value
}

export function batchLimitLabel(summary: CreationBatchSummary) {
  const mode = summary.requestedConcurrency === undefined ? '自动' : '手动 ' + summary.requestedConcurrency
  return (
    mode +
    ' · 本批上限 ' +
    summary.effectiveConcurrency +
    ' · 制作中 ' +
    summary.running +
    ' · 排队 ' +
    summary.pending
  )
}

function parseBatch(value: unknown, fallback: string): CreationBatch {
  const batch = recordOf(value)
  if (
    batch === undefined ||
    typeof batch.id !== 'string' ||
    typeof batch.status !== 'string' ||
    !Array.isArray(batch.items) ||
    recordOf(batch.summary) === undefined
  ) {
    throw invalidResponse(fallback)
  }
  const summary = recordOf(batch.summary)!
  return { ...batch, summary: parseBatchCounts(summary, fallback) } as unknown as CreationBatch
}

function parseBatchCounts(summary: JsonRecord, fallback: string) {
  if (summary.requestedConcurrency !== undefined) positiveLimit(summary.requestedConcurrency, fallback)
  const effectiveConcurrency = positiveLimit(
    summary.effectiveConcurrency ?? recordOf(summary.concurrency)?.maxParallel,
    fallback,
  )
  const cancelled = summary.cancelled ?? 0
  if (typeof cancelled !== 'number' || !Number.isSafeInteger(cancelled) || cancelled < 0)
    throw invalidResponse(fallback)
  return { ...summary, cancelled, effectiveConcurrency }
}

function parseBatchResult(payload: JsonRecord, fallback: string): CreationBatchResult {
  return {
    book: parseBook(payload, fallback),
    creations: parseRuns(payload.creations, fallback),
    batch: parseBatch(payload.batch, fallback),
  }
}

function parsePairing(value: unknown): CreationPairingResult {
  const pairing = recordOf(value)
  if (
    pairing === undefined ||
    typeof pairing.maxItems !== 'number' ||
    !Array.isArray(pairing.rows) ||
    !Array.isArray(pairing.rejected) ||
    recordOf(pairing.counts) === undefined
  ) {
    throw invalidResponse('批量配对响应无效')
  }
  return pairing as unknown as CreationPairingResult
}

function parseBatchStatus(value: unknown): CreationBatchStatus {
  const status = recordOf(value)
  if (
    status === undefined ||
    recordOf(status.scheduler) === undefined ||
    recordOf(status.cas) === undefined ||
    typeof status.workTempFiles !== 'number'
  ) {
    throw invalidResponse('批处理状态响应无效')
  }
  positiveLimit(recordOf(status.scheduler)?.maxParallel, '制作上限无效')
  return status as unknown as CreationBatchStatus
}

export async function batchStudioCreation(
  base: string,
  bookId: string,
  body: unknown,
): Promise<CreationBatchResult> {
  const payload = await requestCreation(
    bookPath(base, bookId, '/creation/batch'),
    jsonInit('POST', body),
    '批量创作失败',
  )
  return parseBatchResult(payload, '批量创作响应无效')
}

export async function getStudioCreationBatch(
  base: string,
  bookId: string,
  batchId: string,
): Promise<CreationBatch> {
  const payload = await requestCreation(
    bookPath(base, bookId, `/creation/batches/${encodeURIComponent(batchId)}`),
    undefined,
    '批次加载失败',
  )
  return parseBatch(payload.batch, '批次响应无效')
}

export async function retryStudioCreationBatch(
  base: string,
  bookId: string,
  batchId: string,
  body: unknown,
): Promise<CreationBatchResult> {
  const payload = await requestCreation(
    bookPath(base, bookId, `/creation/batches/${encodeURIComponent(batchId)}/retry`),
    jsonInit('POST', body),
    '补交失败项失败',
  )
  return parseBatchResult(payload, '补交响应无效')
}

export async function getStudioCreationBatchStatus(
  base: string,
  bookId: string,
): Promise<CreationBatchStatus> {
  const payload = await requestCreation(
    bookPath(base, bookId, '/creation/batch/status'),
    undefined,
    '批处理状态加载失败',
  )
  return parseBatchStatus(payload.batchStatus)
}

export async function pairStudioBatch(
  base: string,
  bookId: string,
  body: unknown,
): Promise<CreationPairingResult> {
  const payload = await requestCreation(
    bookPath(base, bookId, '/creation/batch/pair'),
    jsonInit('POST', body),
    '批量配对失败',
  )
  return parsePairing(payload.pairing)
}

export async function listStudioCreationBatches(base: string, bookId: string): Promise<CreationBatch[]> {
  const payload = await requestCreation(
    bookPath(base, bookId, '/creation/batches'),
    undefined,
    '批次列表加载失败',
  )
  if (!Array.isArray(payload.batches)) throw invalidResponse('批次列表响应无效')
  return payload.batches.map((value) => parseBatch(value, '批次响应无效'))
}

export async function cancelStudioCreationBatchPending(base: string, bookId: string, batchId: string) {
  const path = bookPath(base, bookId, `/creation/batches/${encodeURIComponent(batchId)}/cancel-pending`)
  const payload = await requestCreation(path, jsonInit('POST', {}), '取消排队项失败')
  const batch = parseBatch(payload.batch, '取消批次响应无效')
  const cancelled = payload.cancelled
  if (
    batch.id !== batchId ||
    typeof cancelled !== 'number' ||
    !Number.isSafeInteger(cancelled) ||
    cancelled < 0 ||
    cancelled > batch.summary.cancelled
  )
    throw invalidResponse('取消数量无效')
  return { batch, cancelled }
}

export async function stopStudioCreationRun(base: string, bookId: string, runId: string) {
  const path = bookPath(base, bookId, `/creation/runs/${encodeURIComponent(runId)}/stop`)
  const result = await requestCreation(path, jsonInit('POST', {}), '停止出片失败，请刷新批次查看结果')
  if (result.runId !== runId || result.stage !== 'stopping' || typeof result.requested !== 'boolean')
    throw invalidResponse('停止出片响应无效')
  return { runId, requested: result.requested }
}
