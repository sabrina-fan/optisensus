import { createHash } from 'node:crypto'
import type { AnimationPlatformService } from './animation-platform.service.js'
import { requestDigestOf } from './observability-records.js'
import type {
  ProjectHistoryContextService,
  ProjectHistoryHttpScope,
} from './project-history-context.service.js'
import type { ProjectHistoryStore } from './project-history-store.js'
import { ProjectHistoryError } from './project-history/errors.js'
import { historyDigestMatches } from './project-history/rules.js'
import type {
  ProjectHistoryRecord,
  ProjectHistoryReferenceRecord,
  ProjectHistoryScope,
} from './project-history/types.js'
import { historyEntryView, historyReferenceView } from './project-history/views.js'

const DEFAULT_ACCESS_TTL_SECONDS = 600
const MAX_ACCESS_TTL_SECONDS = 86_400

export type HistoryHttpDeps = {
  context: ProjectHistoryContextService
  platform: AnimationPlatformService
}

export type HistoryAuditInput = {
  action: string
  started: number
  resourceId: string
  body?: unknown
  summary: Record<string, unknown>
}

export function historyAccessGrantTtlSeconds(
  raw: string | undefined = process.env.OPTISENSUS_HISTORY_ACCESS_GRANT_TTL_SECONDS,
): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_ACCESS_TTL_SECONDS
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return DEFAULT_ACCESS_TTL_SECONDS
  return Math.min(parsed, MAX_ACCESS_TTL_SECONDS)
}

export function historyScopeOf(scope: ProjectHistoryHttpScope): ProjectHistoryScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    projectId: scope.projectId,
  }
}

export function invalidHistoryInput(): ProjectHistoryError {
  return new ProjectHistoryError('HISTORY_INVALID_INPUT', '请求参数不合法')
}

export function historyNotFound(): ProjectHistoryError {
  return new ProjectHistoryError('HISTORY_NOT_FOUND', '历史版本不存在或无权访问')
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function historyDisposition(purpose: 'preview' | 'download', fileName: string): string {
  const kind = purpose === 'preview' ? 'inline' : 'attachment'
  const ascii = fileName.replace(/[^\x20-\x7e]/gu, '_').replace(/["\\\r\n]/gu, '_')
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

export function activeReferenceCount(references: readonly ProjectHistoryReferenceRecord[]): number {
  return references.filter((entry) => entry.state === 'active').length
}

export async function auditHistory(
  deps: HistoryHttpDeps,
  scope: ProjectHistoryHttpScope,
  input: HistoryAuditInput,
): Promise<void> {
  await deps.context.audit(scope, {
    action: input.action,
    resourceType: 'project_history',
    resourceId: input.resourceId,
    ...(input.body === undefined ? {} : { requestDigest: requestDigestOf(input.body) }),
    durationMs: Date.now() - input.started,
    resultSummary: input.summary,
  })
}

export async function historyOrThrow(
  store: ProjectHistoryStore,
  scope: ProjectHistoryScope,
  historyId: string,
): Promise<ProjectHistoryRecord> {
  const record = await store.findHistory(scope, historyId)
  if (!record) throw historyNotFound()
  return record
}

export async function historyDetailOf(
  store: ProjectHistoryStore,
  scope: ProjectHistoryScope,
  record: ProjectHistoryRecord,
  now: Date,
): Promise<Record<string, unknown>> {
  const references = await store.listReferences(scope, record.id)
  const count = activeReferenceCount(references)
  return {
    ...historyEntryView({ ...record, activeReferenceCount: count }, now),
    references: references.map(historyReferenceView),
  }
}

export async function historyDetailBody(
  store: ProjectHistoryStore,
  scope: ProjectHistoryHttpScope,
  record: ProjectHistoryRecord,
): Promise<Record<string, unknown>> {
  const detail = await historyDetailOf(store, historyScopeOf(scope), record, new Date())
  return { status: 'ok', history: detail }
}

export async function fetchHistoryOutput(
  platform: AnimationPlatformService,
  scope: ProjectHistoryHttpScope,
  history: ProjectHistoryRecord,
): Promise<Buffer> {
  try {
    return await platform.downloadOutput(platform.callerOf(scope), history.outputVersionId)
  } catch {
    throw new ProjectHistoryError('HISTORY_OUTPUT_UNAVAILABLE', '成片对象暂不可用，请稍后重试')
  }
}

function verifiedHistoryOutput(
  history: ProjectHistoryRecord,
  bytes: Buffer,
): { sha256: string; byteSize: number } {
  const actual = { sha256: sha256Hex(bytes), byteSize: bytes.length }
  const original = { sha256: history.outputSha256, byteSize: history.outputBytes }
  if (!historyDigestMatches(original, actual)) {
    throw new ProjectHistoryError('HISTORY_OUTPUT_UNAVAILABLE', '成片对象与历史记录不一致')
  }
  return actual
}

export async function fetchVerifiedHistoryOutput(
  deps: HistoryHttpDeps,
  scope: ProjectHistoryHttpScope,
  history: ProjectHistoryRecord,
): Promise<{ bytes: Buffer; actual: { sha256: string; byteSize: number } }> {
  const bytes = await fetchHistoryOutput(deps.platform, scope, history)
  return { bytes, actual: verifiedHistoryOutput(history, bytes) }
}
