import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { reaperFor } from './qa-load-reaper.mts'
import { signActorToken } from '../../../../tools/dev/integration/identity-token.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { inspectWorkerCas, walkFiles } from './qa-load-cache.mts'
import { workspaceProcesses } from './qa-load-cleanup.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import { QUEUE_VIDEO_SECONDS, type QaLoadFixtures } from './qa-load-fixtures.mts'
import { namespacePrefix } from './qa-load-inspect.mts'
import type {
  RuntimeExecutionRow,
  RuntimeQueueRow,
} from '../../../../infrastructure/database/support/qa-load-runtime-db.mts'
import type { PreviewRequest } from './preview-http-flow.mts'

export const TRANSCODE_MAX_ACTIVE = 1
export function transcodePolicy(queueTimeoutMs: number, timeoutMs?: number) {
  return JSON.stringify({
    providers: {
      'media.transcode': { maxActive: TRANSCODE_MAX_ACTIVE, maxQueued: 1, timeoutMs, queueTimeoutMs },
    },
  })
}

export const GIB = 1024 ** 3
const PREVIEW_CACHE_TTL_ENV = '0'
export const QUEUE_VIDEO_MS = QUEUE_VIDEO_SECONDS.map((seconds) => seconds * 1000)

export const EXTRA_ENV: Record<string, string> = {
  OPTISENSUS_PREVIEW_WAIT_MS: '0',
  OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: PREVIEW_CACHE_TTL_ENV,
  OPTISENSUS_CREATION_DISK_BUDGET_BYTES: '5000000',
  OPTISENSUS_CREATION_ADMISSION_WAIT_MS: '200',
  OPTISENSUS_DEPTH_JOB_TIMEOUT_MS: '500',
}

export type PreviewCacheEntryView = {
  rel: string
  state: string
  attempt: number
  executionId?: string
  idempotencyKey: string
  sourceSha256: string
  proxyVersionId?: string
  lease?: { id: string; expiresAt: string }
  expiresAt: string
  updatedAt: string
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function round(value: number): number {
  return Math.round(value * 100) / 100
}

export async function waitFor<T>(
  description: string,
  check: () => Promise<T | undefined | false>,
  timeoutMs = 30000,
  intervalMs = 80,
): Promise<T> {
  const startedAt = Date.now()
  for (;;) {
    const value = await check()
    if (value !== undefined && value !== false) return value
    if (Date.now() - startedAt > timeoutMs) throw new Error(`等待超时：${description}`)
    await sleep(intervalMs)
  }
}

export function ctxWithBase(env: QaLoadEnvironment, base: string): FlowContext {
  return { ...env.ctx, client: createApiClient(base) }
}

export function previewRequestFor(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  video: UploadedAsset,
): PreviewRequest {
  return {
    group: env.groups.ic,
    project: fixtures.projectIc,
    assetId: video.asset.id,
    versionId: video.version.versionId,
  }
}

async function previewCacheEntries(root: string): Promise<PreviewCacheEntryView[]> {
  const files = await walkFiles(root)
  const out: PreviewCacheEntryView[] = []
  for (const file of files) {
    if (!file.rel.endsWith('.json')) continue
    try {
      const parsed = JSON.parse(await readFile(file.path, 'utf8')) as Record<string, unknown>
      const lease = parsed.lease as { id?: unknown; expiresAt?: unknown } | undefined
      out.push({
        rel: file.rel,
        state: String(parsed.state),
        attempt: typeof parsed.attempt === 'number' ? parsed.attempt : 0,
        ...(typeof parsed.executionId === 'string' ? { executionId: parsed.executionId } : {}),
        idempotencyKey: String(parsed.idempotencyKey),
        sourceSha256: String(parsed.sourceSha256),
        ...(typeof parsed.proxyVersionId === 'string' ? { proxyVersionId: parsed.proxyVersionId } : {}),
        ...(lease !== undefined && typeof lease.id === 'string' && typeof lease.expiresAt === 'string'
          ? { lease: { id: lease.id, expiresAt: lease.expiresAt } }
          : {}),
        expiresAt: String(parsed.expiresAt),
        updatedAt: String(parsed.updatedAt),
      })
    } catch {
      out.push({
        rel: file.rel,
        state: 'unreadable',
        attempt: 0,
        idempotencyKey: '',
        sourceSha256: '',
        expiresAt: '',
        updatedAt: '',
      })
    }
  }
  return out.sort((left, right) => left.rel.localeCompare(right.rel))
}

export async function cacheEntryForVideo(
  env: QaLoadEnvironment,
  video: UploadedAsset,
): Promise<PreviewCacheEntryView | undefined> {
  const entries = await previewCacheEntries(env.dirs.previewCache)
  return entries.find((entry) => entry.sourceSha256 === video.version.sha256)
}

export async function executionsOfVideo(
  env: QaLoadEnvironment,
  video: UploadedAsset,
): Promise<RuntimeExecutionRow[]> {
  const rows = await env.runtimeDb.executionRows(namespacePrefix(env))
  return rows.filter((row) => row.assetVersionId === video.version.versionId)
}

export async function queueRowById(
  env: QaLoadEnvironment,
  executionId: string,
): Promise<RuntimeQueueRow | undefined> {
  const rows = await env.runtimeDb.queueRows(namespacePrefix(env))
  return rows.find((row) => row.executionId === executionId)
}

export async function executionById(
  env: QaLoadEnvironment,
  executionId: string,
): Promise<RuntimeExecutionRow | undefined> {
  const rows = await env.runtimeDb.executionRows(namespacePrefix(env))
  return rows.find((row) => row.id === executionId)
}

export async function activeReservationOf(env: QaLoadEnvironment) {
  return env.runtimeDb.activeQueueReservation()
}

async function workerCleanOf(env: QaLoadEnvironment) {
  const cas = await inspectWorkerCas(env.dirs.workerWork)
  const processes = await workspaceProcesses(env.workspace)
  const reservation = await activeReservationOf(env)
  return {
    workerCas: cas,
    processCount: processes.length,
    processes,
    reservation,
    clean: cas.workEntries === 0 && cas.tmpFiles === 0 && processes.length === 0 && reservation.count === 0,
  }
}

export async function waitWorkerClean(env: QaLoadEnvironment, description: string, timeoutMs = 15000) {
  const startedAt = Date.now()
  const result = await waitFor(
    description,
    async () => {
      const state = await workerCleanOf(env)
      return state.clean ? state : undefined
    },
    timeoutMs,
    100,
  )
  return { waitedMs: Date.now() - startedAt, ...result }
}

export async function waitQueueState(
  env: QaLoadEnvironment,
  executionId: string,
  input: { executionStatus?: string; queueStatus?: string },
  timeoutMs = 30000,
) {
  return waitFor(
    `execution ${executionId} ${JSON.stringify(input)}`,
    async () => {
      const execution = await executionById(env, executionId)
      const queue = await queueRowById(env, executionId)
      if (execution === undefined || queue === undefined) return undefined
      if (input.executionStatus !== undefined && execution.status !== input.executionStatus) return undefined
      if (input.queueStatus !== undefined && queue.status !== input.queueStatus) return undefined
      return { execution, queue }
    },
    timeoutMs,
  )
}

function platformHeaders(env: QaLoadEnvironment, reap = false): Record<string, string> {
  const owner = env.groups.ic
  const worker = reap ? reaperFor(env.context) : undefined
  const sign = (): string =>
    signActorToken({
      manifest: env.context.manifest,
      runtimeSecrets: env.context.runtimeSecrets,
      actor: 'primary',
      ownerNamespace: owner.namespace,
      actorId: owner.account.userId,
      scope: 'platform.probe media.execute',
    }).token
  return {
    authorization: `Bearer ${worker?.token() ?? sign()}`,
    'content-type': 'application/json',
    'x-tenant-id': env.context.manifest.identity.tenantId,
    'x-namespace': owner.namespace,
    'x-actor-id': worker?.actorId ?? owner.account.userId,
    'x-trace-id': randomUUID(),
  }
}

async function platformPost(
  env: QaLoadEnvironment,
  path: string,
  bodyText: string,
): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  const response = await fetch(`${env.urls.platformApi}${path}`, {
    method: 'POST',
    headers: platformHeaders(env, path === '/v2/executions/reap'),
    body: bodyText,
  })
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>
    }
  } catch {
    body = {}
  }
  return { status: response.status, body, text }
}

export async function cancelExecution(env: QaLoadEnvironment, executionId: string) {
  const startedAt = performance.now()
  const response = await platformPost(env, `/v2/executions/${executionId}/cancel`, '{}')
  assert.equal(response.status, 202, `取消执行失败: ${response.status} ${response.text.slice(0, 200)}`)
  assert.equal(response.body.executionId, executionId)
  return { latencyMs: round(performance.now() - startedAt), status: response.status }
}

export async function reapExpired(env: QaLoadEnvironment) {
  const startedAt = performance.now()
  const response = await platformPost(env, '/v2/executions/reap', '{}')
  assert.equal(response.status, 200, `回收超时执行失败: ${response.status} ${response.text.slice(0, 200)}`)
  const reaped = Array.isArray(response.body.reaped)
    ? (response.body.reaped as Record<string, unknown>[])
    : []
  return { latencyMs: round(performance.now() - startedAt), reaped }
}

export function assertPendingResponse(response: ApiResponse, status = 202): void {
  assert.equal(response.status, status, `预览响应异常: ${response.status} ${response.text.slice(0, 300)}`)
  const body = response.body as { preview?: { state?: string } }
  assert.equal(body.preview?.state, 'pending')
}
