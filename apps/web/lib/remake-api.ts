import { invalidResponse, projectsPath, remakeBase, requestJson } from './remake-http.ts'
import {
  parseFrame,
  parseFrameReply,
  parseProjects,
  parseReference,
  parseReferences,
} from './remake-parse.ts'
import type {
  RemakeFrame,
  RemakeImportOutcome,
  RemakeProjects,
  RemakeReference,
  RemakeResult,
} from './remake-types.ts'

function parseFrames(payload: Record<string, unknown>, status: number): RemakeResult<RemakeFrame[]> {
  if (payload.status !== 'ok' || !Array.isArray(payload.frames)) return invalidResponse(status)
  const frames: RemakeFrame[] = []
  for (const item of payload.frames) {
    const frame = parseFrame(item)
    if (!frame) return invalidResponse(status)
    frames.push(frame)
  }
  return { ok: true, status, value: frames }
}

export async function listRemakeProjects(workspaceId: string): Promise<RemakeResult<RemakeProjects>> {
  const reply = await requestJson(projectsPath(workspaceId))
  if (!reply.ok) return reply
  return parseProjects(reply.payload, reply.status)
}

export async function listReferences(
  workspaceId: string,
  projectId: string,
): Promise<RemakeResult<RemakeReference[]>> {
  const reply = await requestJson(remakeBase(workspaceId, projectId))
  if (!reply.ok) return reply
  return parseReferences(reply.payload, reply.status)
}

export async function importReference(
  workspaceId: string,
  projectId: string,
  input: { assetId: string; versionId: string },
): Promise<RemakeResult<RemakeImportOutcome>> {
  const reply = await requestJson(remakeBase(workspaceId, projectId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok') return invalidResponse(reply.status)
  const reference = parseReference(reply.payload.reference)
  if (!reference || typeof reply.payload.replayed !== 'boolean') return invalidResponse(reply.status)
  return {
    ok: true,
    status: reply.status,
    value: { reference, replayed: reply.payload.replayed },
  }
}

export async function listFrames(
  workspaceId: string,
  projectId: string,
  referenceId: string,
): Promise<RemakeResult<RemakeFrame[]>> {
  const reply = await requestJson(
    `${remakeBase(workspaceId, projectId)}/${encodeURIComponent(referenceId)}/frames`,
  )
  if (!reply.ok) return reply
  return parseFrames(reply.payload, reply.status)
}

export async function createFrame(
  workspaceId: string,
  projectId: string,
  referenceId: string,
  input: { timeSeconds: string; requestKey?: string },
): Promise<RemakeResult<RemakeFrame>> {
  const reply = await requestJson(
    `${remakeBase(workspaceId, projectId)}/${encodeURIComponent(referenceId)}/frames`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!reply.ok) return reply
  return parseFrameReply(reply.payload, reply.status)
}

export async function reconcileFrame(
  workspaceId: string,
  projectId: string,
  referenceId: string,
  frameId: string,
): Promise<RemakeResult<RemakeFrame>> {
  const reply = await requestJson(
    `${remakeBase(workspaceId, projectId)}/${encodeURIComponent(referenceId)}/frames/${encodeURIComponent(frameId)}/reconcile`,
    { method: 'POST' },
  )
  if (!reply.ok) return reply
  return parseFrameReply(reply.payload, reply.status)
}
