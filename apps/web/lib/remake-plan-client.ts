import { triggerBrowserDownload } from './delivery-download.ts'
import { invalidResponse, requestJson } from './remake-http.ts'
import { sha256OfBlob } from './upload-stream.ts'
import { asRecord } from './remake-values.ts'
import type {
  RemakeDownloadGrant,
  RemakePlanDetail,
  RemakePlanEngine,
  RemakePlanRun,
  RemakePlanShotReplacement,
  RemakePlanSummary,
} from './remake-plan-types.ts'
import type { RemakeResult } from './remake-types.ts'

function plansBase(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects/${encodeURIComponent(projectId)}/remake-plans`
}

function detailFrom(payload: Record<string, unknown>, status: number): RemakeResult<RemakePlanDetail> {
  if (payload.status !== 'ok' || !payload.plan || !payload.version || !Array.isArray(payload.versions)) {
    return invalidResponse(status)
  }
  return {
    ok: true,
    status,
    value: {
      plan: payload.plan as RemakePlanSummary,
      version: payload.version as RemakePlanDetail['version'],
      versions: payload.versions as RemakePlanDetail['versions'],
      runs: Array.isArray(payload.runs) ? (payload.runs as RemakePlanRun[]) : [],
    },
  }
}

export async function listRemakeEngines(
  workspaceId: string,
  projectId: string,
): Promise<RemakeResult<RemakePlanEngine[]>> {
  const reply = await requestJson(`${plansBase(workspaceId, projectId)}/engines`)
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !Array.isArray(reply.payload.engines)) {
    return invalidResponse(reply.status)
  }
  return { ok: true, status: reply.status, value: reply.payload.engines as RemakePlanEngine[] }
}

export async function listRemakePlans(
  workspaceId: string,
  projectId: string,
  referenceId?: string,
): Promise<RemakeResult<RemakePlanSummary[]>> {
  const query = referenceId ? `?referenceId=${encodeURIComponent(referenceId)}` : ''
  const reply = await requestJson(`${plansBase(workspaceId, projectId)}${query}`)
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !Array.isArray(reply.payload.plans)) {
    return invalidResponse(reply.status)
  }
  return { ok: true, status: reply.status, value: reply.payload.plans as RemakePlanSummary[] }
}

export async function getRemakePlan(
  workspaceId: string,
  projectId: string,
  planId: string,
): Promise<RemakeResult<RemakePlanDetail>> {
  const reply = await requestJson(`${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}`)
  if (!reply.ok) return reply
  return detailFrom(reply.payload, reply.status)
}

export async function createRemakePlan(
  workspaceId: string,
  projectId: string,
  input: {
    requestKey: string
    referenceId: string
    name: string
    cuts?: number[]
    speechProfileKey?: string
    ocrProfileKey?: string
    depthJobId?: string
    requireDepth?: boolean
  },
): Promise<RemakeResult<RemakePlanDetail>> {
  const reply = await requestJson(plansBase(workspaceId, projectId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!reply.ok) return reply
  return detailFrom(reply.payload, reply.status)
}

export async function patchRemakePlan(
  workspaceId: string,
  projectId: string,
  planId: string,
  input: {
    expectedVersion: number
    name?: string
    audio?: RemakePlanDetail['version']['snapshot']['audio']
    shots?: {
      index: number
      replacement?: RemakePlanShotReplacement | null
      camera?: 'follow' | 'fixed' | 'push' | 'pull' | 'left' | 'right' | 'up' | 'down'
      amount?: number
      transition?: 'cut' | 'dissolve' | 'fade' | 'wipe' | 'slide' | 'zoom'
      transitionFrames?: number
      direction?: 'left' | 'right' | 'up' | 'down'
      heading?: string
      body?: string
      hideText?: boolean
    }[]
  },
): Promise<RemakeResult<RemakePlanDetail>> {
  const reply = await requestJson(`${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!reply.ok) return reply
  return detailFrom(reply.payload, reply.status)
}

export async function reviewRemakeShot(
  workspaceId: string,
  projectId: string,
  planId: string,
  shotIndex: number,
  input: { expectedVersion: number; status: 'pending' | 'approved' | 'flagged'; note: string | null },
): Promise<RemakeResult<RemakePlanDetail>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/shots/${shotIndex}/review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!reply.ok) return reply
  return detailFrom(reply.payload, reply.status)
}

export async function reconcileRemakeAnalysis(
  workspaceId: string,
  projectId: string,
  planId: string,
): Promise<RemakeResult<RemakePlanDetail>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/analysis/reconcile`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  )
  if (!reply.ok) return reply
  return detailFrom(reply.payload, reply.status)
}

export async function cancelRemakeAnalysis(
  workspaceId: string,
  projectId: string,
  planId: string,
): Promise<RemakeResult<RemakePlanDetail>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/analysis/cancel`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  )
  if (!reply.ok) return reply
  return detailFrom(reply.payload, reply.status)
}

export async function runRemakePreviewOrExport(
  workspaceId: string,
  projectId: string,
  planId: string,
  kind: 'preview' | 'export',
  input: { requestKey: string; engine: 'self' | 'internal-popost'; version?: number; async?: boolean },
): Promise<RemakeResult<RemakePlanRun>> {
  const suffix = kind === 'preview' ? 'previews' : 'exports'
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/${suffix}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !reply.payload.run) return invalidResponse(reply.status)
  return { ok: true, status: reply.status, value: reply.payload.run as RemakePlanRun }
}

export async function cancelRemakeRun(
  workspaceId: string,
  projectId: string,
  planId: string,
  runId: string,
): Promise<RemakeResult<RemakePlanRun>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/runs/${encodeURIComponent(runId)}/cancel`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  )
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !reply.payload.run) return invalidResponse(reply.status)
  return { ok: true, status: reply.status, value: reply.payload.run as RemakePlanRun }
}

export async function recoverRemakeRun(
  workspaceId: string,
  projectId: string,
  planId: string,
  runId: string,
): Promise<RemakeResult<RemakePlanRun>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/runs/${encodeURIComponent(runId)}/recover`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  )
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !reply.payload.run) return invalidResponse(reply.status)
  return { ok: true, status: reply.status, value: reply.payload.run as RemakePlanRun }
}

function downloadAddress(value: unknown): boolean {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  return allowedDownloadUrl(new URL(value))
}

function allowedDownloadUrl(url: URL): boolean {
  if (url.username || url.password || url.hash) return false
  return isHttps(url) || isLocalHttp(url)
}

function isHttps(url: URL): boolean {
  return url.protocol === 'https:'
}

function isLocalHttp(url: URL): boolean {
  return url.protocol === 'http:' && url.hostname === '127.0.0.1'
}

function nonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function validGrantTarget(grant: Record<string, unknown>, expectedVersionId?: string): boolean {
  if (grant.method !== 'GET' || grant.purpose !== 'transfer' || !downloadAddress(grant.url)) return false
  if (!nonEmptyText(grant.versionId)) return false
  return expectedVersionId === undefined || grant.versionId === expectedVersionId
}

function validGrantMetadata(grant: Record<string, unknown>): boolean {
  if (!nonEmptyText(grant.expiresAt) || !(Date.parse(grant.expiresAt) > Date.now())) return false
  return (
    nonEmptyText(grant.fileName) &&
    nonEmptyText(grant.contentType) &&
    typeof grant.sha256 === 'string' &&
    /^[a-f0-9]{64}$/iu.test(grant.sha256) &&
    typeof grant.bytes === 'number' &&
    Number.isSafeInteger(grant.bytes) &&
    grant.bytes > 0
  )
}

function validDownloadGrant(value: unknown, versionId?: string): value is RemakeDownloadGrant {
  const grant = asRecord(value)
  return !!grant && validGrantTarget(grant, versionId) && validGrantMetadata(grant)
}

function downloadFailure(status: number, code: string, message: string): RemakeResult<never> {
  return { ok: false, error: { status, code, message } }
}

function invalidGrant(): RemakeResult<never> {
  return downloadFailure(0, 'REMAKE_GRANT_INVALID', '下载授权无效或已过期，请重新申请')
}

function normalizedMediaType(value: string): string {
  return value.split(';', 1)[0]?.trim().toLowerCase() ?? ''
}

async function validDownloadedBlob(grant: RemakeDownloadGrant, blob: Blob): Promise<boolean> {
  return (
    blob.size === grant.bytes &&
    normalizedMediaType(blob.type) === normalizedMediaType(grant.contentType) &&
    (await sha256OfBlob(blob)) === grant.sha256.toLowerCase()
  )
}

function grantResponseFailure(response: Response): RemakeResult<never> {
  if ([401, 403, 410].includes(response.status)) {
    return downloadFailure(response.status, 'REMAKE_GRANT_INVALID', '下载授权已撤销或已过期，请重新申请')
  }
  return downloadFailure(response.status, 'REMAKE_DOWNLOAD_FAILED', `复刻文件下载失败（${response.status}）`)
}

async function fetchGrantBlob(grant: RemakeDownloadGrant, signal?: AbortSignal): Promise<RemakeResult<Blob>> {
  const timeout = AbortSignal.timeout(60_000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response
  try {
    response = await fetch(grant.url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: combined,
    })
  } catch {
    return downloadFailure(0, 'REMAKE_DOWNLOAD_FAILED', '复刻文件下载失败，请稍后重试')
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined)
    return grantResponseFailure(response)
  }
  try {
    return { ok: true, status: response.status, value: await response.blob() }
  } catch {
    return downloadFailure(response.status, 'REMAKE_DOWNLOAD_FAILED', '复刻文件读取失败，请稍后重试')
  }
}

export type RemakeDownloadControl = {
  signal?: AbortSignal | undefined
  canSave?: (() => boolean) | undefined
}

function downloadControl(value?: AbortSignal | RemakeDownloadControl): RemakeDownloadControl {
  if (!value) return {}
  return 'aborted' in value ? { signal: value } : value
}

function downloadCancelled(): RemakeResult<never> {
  return downloadFailure(0, 'REMAKE_DOWNLOAD_CANCELLED', '复刻文件下载已取消，未保存到本地')
}

function downloadStale(): RemakeResult<never> {
  return downloadFailure(0, 'REMAKE_DOWNLOAD_STALE', '当前复刻运行或项目已变化，未保存到本地')
}

function blockedDownload(
  grant: RemakeDownloadGrant,
  expectedVersionId: string,
  control: RemakeDownloadControl,
): RemakeResult<never> | null {
  if (!validDownloadGrant(grant, expectedVersionId)) return invalidGrant()
  if (control.signal?.aborted) return downloadCancelled()
  if (control.canSave && !control.canSave()) return downloadStale()
  return null
}

export async function requestRemakeGrant(
  workspaceId: string,
  projectId: string,
  planId: string,
  runId: string,
  expectedVersionId?: string,
): Promise<RemakeResult<RemakeDownloadGrant>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/runs/${encodeURIComponent(runId)}/download-grants`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  )
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !validDownloadGrant(reply.payload.grant, expectedVersionId))
    return invalidResponse(reply.status)
  return { ok: true, status: reply.status, value: reply.payload.grant }
}

export async function downloadRemakeGrant(
  grant: RemakeDownloadGrant,
  expectedVersionId: string,
  control?: AbortSignal | RemakeDownloadControl,
): Promise<RemakeResult<void>> {
  const download = downloadControl(control)
  const initialBlocked = blockedDownload(grant, expectedVersionId, download)
  if (initialBlocked) return initialBlocked
  const fetched = await fetchGrantBlob(grant, download.signal)
  if (!fetched.ok) return fetched
  const fetchedBlocked = blockedDownload(grant, expectedVersionId, download)
  if (fetchedBlocked) return fetchedBlocked
  if (!(await validDownloadedBlob(grant, fetched.value))) {
    return downloadFailure(fetched.status, 'REMAKE_DOWNLOAD_INVALID', '复刻文件校验失败，未保存到本地')
  }
  const finalBlocked = blockedDownload(grant, expectedVersionId, download)
  if (finalBlocked) return finalBlocked
  const objectUrl = URL.createObjectURL(fetched.value)
  try {
    triggerBrowserDownload(objectUrl, grant.fileName)
  } finally {
    globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
  return { ok: true, status: fetched.status, value: undefined }
}
