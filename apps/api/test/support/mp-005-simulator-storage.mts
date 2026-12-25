import type { IncomingMessage, ServerResponse } from 'node:http'
import { authenticate } from './mp-005-simulator-auth.mts'
import { readJson, sendJson } from './mp-005-simulator-http.mts'
import { invalidRequest, isRecord } from './mp-005-simulator-shared.mts'
import { SimHttpError, type SimRequestRecord, type SimulatorState } from './mp-005-simulator-types.mts'

const HOLD_PATH = /^\/v1\/storage\/assets\/([^/]+)\/holds(?:\/([^/]+))?$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u

function decode(value: string): string | undefined {
  try {
    return decodeURIComponent(value)
  } catch {
    return undefined
  }
}

function holdKey(ownerNamespace: string, versionId: string, holderId: string): string {
  return `${ownerNamespace}|${versionId}|${holderId}`
}

function parseHoldPath(pathname: string): { versionId: string; holderId?: string } | undefined {
  const match = HOLD_PATH.exec(pathname)
  if (!match) return undefined
  const versionId = decode(match[1] as string)
  const holderId = match[2] === undefined ? undefined : decode(match[2])
  if (!versionId || !KEY.test(versionId)) invalidRequest()
  if (holderId !== undefined && !KEY.test(holderId)) invalidRequest()
  return { versionId, ...(holderId === undefined ? {} : { holderId }) }
}

function requireMethod(request: IncomingMessage, expected: 'POST' | 'DELETE'): void {
  if ((request.method ?? 'GET') !== expected) throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
}

async function activateHold(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  versionId: string,
): Promise<void> {
  requireMethod(request, 'POST')
  const claims = authenticate(request, state, 'storage.write')
  record.claims = claims
  const body = await readJson(request)
  record.body = body
  if (!isRecord(body) || Object.keys(body).length !== 1) invalidRequest()
  const holderId = body.holderId
  if (typeof holderId !== 'string' || !KEY.test(holderId)) invalidRequest()
  state.holds.set(holdKey(claims.ownerNamespace, versionId, holderId), {
    versionId,
    holderId,
    ownerNamespace: claims.ownerNamespace,
  })
  sendJson(response, 200, { hold: { versionId, holderId, state: 'active' } })
}

function releaseHold(input: {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly record: SimRequestRecord
  readonly versionId: string
  readonly holderId: string
}): void {
  const { state, request, response, record, versionId, holderId } = input
  requireMethod(request, 'DELETE')
  const claims = authenticate(request, state, 'storage.write')
  record.claims = claims
  state.holds.delete(holdKey(claims.ownerNamespace, versionId, holderId))
  sendJson(response, 200, { hold: { versionId, holderId, state: 'released' } })
}

export async function handleStorageSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  record: SimRequestRecord,
): Promise<boolean> {
  const parsed = parseHoldPath(url.pathname)
  if (!parsed) return false
  if (parsed.holderId === undefined) {
    await activateHold(state, request, response, record, parsed.versionId)
  } else {
    releaseHold({ state, request, response, record, versionId: parsed.versionId, holderId: parsed.holderId })
  }
  return true
}
