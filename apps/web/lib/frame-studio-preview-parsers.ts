import { asRecord } from './identity-client.ts'
import type { StudioJobEvent, StudioPreviewLink } from './frame-studio-api-types.ts'
import { missing, numberField, stringOf } from './frame-studio-api-primitives.ts'

export function parsePreviewLink(payload: unknown): StudioPreviewLink | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const link = asRecord(row.link)
  if (!link) return undefined
  const token = stringOf(link.token)
  const jobId = stringOf(link.jobId)
  const assetVersionId = stringOf(link.assetVersionId)
  const outputObjectVersion = stringOf(link.outputObjectVersion)
  const issuedAt = stringOf(link.issuedAt)
  const expiresAt = stringOf(link.expiresAt)
  const ttlSeconds = numberField(link.ttlSeconds)
  if (missing([token, jobId, assetVersionId, outputObjectVersion, issuedAt, expiresAt, ttlSeconds])) {
    return undefined
  }
  return {
    token: token!,
    jobId: jobId!,
    assetVersionId: assetVersionId!,
    outputObjectVersion: outputObjectVersion!,
    issuedAt: issuedAt!,
    expiresAt: expiresAt!,
    ttlSeconds: ttlSeconds!,
    reexecuted: link.reexecuted === true,
  }
}

export function parseRevoke(payload: unknown): { revoked: boolean; revokedAt: string } | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok' || row.revoked !== true) return undefined
  const revokedAt = stringOf(row.revokedAt)
  return revokedAt === undefined ? undefined : { revoked: true, revokedAt }
}

function parseEvents(value: unknown): StudioJobEvent[] | undefined {
  if (!Array.isArray(value)) return undefined
  const events: StudioJobEvent[] = []
  for (const entry of value) {
    const row = asRecord(entry)
    if (!row) return undefined
    const seq = numberField(row.seq)
    const type = stringOf(row.type)
    const payload = asRecord(row.payload)
    const createdAt = stringOf(row.createdAt)
    if (missing([seq, type, payload, createdAt])) return undefined
    events.push({
      seq: seq!,
      type: type!,
      payload: payload!,
      createdAt: createdAt!,
    })
  }
  return events
}

export function parseStudioEvents(payload: unknown): StudioJobEvent[] | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  return parseEvents(row.events)
}
