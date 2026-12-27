import { invalidResponse, requestJson } from './remake-http.ts'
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

export async function requestRemakeGrant(
  workspaceId: string,
  projectId: string,
  planId: string,
  runId: string,
): Promise<RemakeResult<RemakeDownloadGrant>> {
  const reply = await requestJson(
    `${plansBase(workspaceId, projectId)}/${encodeURIComponent(planId)}/runs/${encodeURIComponent(runId)}/download-grants`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  )
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !reply.payload.grant) return invalidResponse(reply.status)
  return { ok: true, status: reply.status, value: reply.payload.grant as RemakeDownloadGrant }
}
