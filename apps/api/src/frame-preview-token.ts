import { createHmac, timingSafeEqual } from 'node:crypto'

export const MAX_PREVIEW_LINK_TTL_SECONDS = 60
export const DEFAULT_PREVIEW_LINK_TTL_SECONDS = 30

export type PreviewTokenPayload = {
  readonly jobId: string
  readonly workspaceId: string
  readonly projectId: string
  readonly workbench: string
  readonly actorId: string
  readonly assetVersionId: string
  readonly outputObjectVersion: string
  readonly issuedAtMs: number
  readonly expiresAtMs: number
  readonly nonce: string
}

export type PreviewTokenOutcome =
  | { readonly ok: true; readonly payload: PreviewTokenPayload }
  | { readonly ok: false; readonly code: 'PREVIEW_LINK_INVALID' | 'PREVIEW_LINK_EXPIRED' }

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function sign(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function validNonce(value: unknown): value is string {
  return isText(value) && value.length >= 8 && value.length <= 128
}

function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function validWindow(issuedAtMs: number, expiresAtMs: number): boolean {
  return expiresAtMs > issuedAtMs && expiresAtMs - issuedAtMs <= MAX_PREVIEW_LINK_TTL_SECONDS * 1000
}

function validLabel(value: unknown): value is string {
  return isText(value) && value.length > 0 && value.length <= 128
}

const LABEL_FIELDS = [
  'jobId',
  'workspaceId',
  'projectId',
  'workbench',
  'actorId',
  'assetVersionId',
  'outputObjectVersion',
] as const

function validPayloadFields(row: Record<string, unknown>): boolean {
  const labelsValid = LABEL_FIELDS.every((key) => validLabel(row[key]))
  if (!labelsValid) return false
  if (!validNonce(row.nonce)) return false
  if (!validTimestamp(row.issuedAtMs) || !validTimestamp(row.expiresAtMs)) return false
  return validWindow(row.issuedAtMs, row.expiresAtMs)
}

function parsePayload(value: unknown): PreviewTokenPayload | undefined {
  if (!isRecord(value)) return undefined
  if (!validPayloadFields(value)) return undefined
  return {
    jobId: value.jobId as string,
    workspaceId: value.workspaceId as string,
    projectId: value.projectId as string,
    workbench: value.workbench as string,
    actorId: value.actorId as string,
    assetVersionId: value.assetVersionId as string,
    outputObjectVersion: value.outputObjectVersion as string,
    issuedAtMs: value.issuedAtMs as number,
    expiresAtMs: value.expiresAtMs as number,
    nonce: value.nonce as string,
  }
}

export function previewTtlSeconds(raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/u.test(raw)) return DEFAULT_PREVIEW_LINK_TTL_SECONDS
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return DEFAULT_PREVIEW_LINK_TTL_SECONDS
  return Math.min(MAX_PREVIEW_LINK_TTL_SECONDS, parsed)
}

export function issuePreviewToken(
  input: {
    readonly jobId: string
    readonly workspaceId: string
    readonly projectId: string
    readonly workbench: string
    readonly actorId: string
    readonly assetVersionId: string
    readonly outputObjectVersion: string
    readonly nonce: string
    readonly ttlSeconds: number
    readonly nowMs: number
  },
  secret: string,
): { readonly token: string; readonly payload: PreviewTokenPayload } {
  if (secret.length < 16) throw new RangeError('预览链接签名密钥未配置')
  const ttl = Math.min(MAX_PREVIEW_LINK_TTL_SECONDS, Math.max(1, Math.floor(input.ttlSeconds)))
  const payload: PreviewTokenPayload = {
    jobId: input.jobId,
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    workbench: input.workbench,
    actorId: input.actorId,
    assetVersionId: input.assetVersionId,
    outputObjectVersion: input.outputObjectVersion,
    issuedAtMs: input.nowMs,
    expiresAtMs: input.nowMs + ttl * 1000,
    nonce: input.nonce,
  }
  const body = encode(payload)
  return { token: `${body}.${sign(secret, body)}`, payload }
}

function splitToken(token: string): { body: string; signature: string } | undefined {
  const [body, signature, extra] = token.split('.')
  if (body === undefined || signature === undefined || extra !== undefined) return undefined
  if (body.length === 0 || signature.length === 0) return undefined
  return { body, signature }
}

function signatureMatches(secret: string, body: string, signature: string): boolean {
  const left = Buffer.from(signature, 'utf8')
  const right = Buffer.from(sign(secret, body), 'utf8')
  return left.length === right.length && timingSafeEqual(left, right)
}

function decodePayload(body: string): PreviewTokenPayload | undefined {
  try {
    return parsePayload(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')))
  } catch {
    return undefined
  }
}

export function verifyPreviewToken(
  token: string,
  secret: string,
  jobId: string,
  nowMs: number,
): PreviewTokenOutcome {
  if (secret.length < 16 || token.length > 2048) return { ok: false, code: 'PREVIEW_LINK_INVALID' }
  const parts = splitToken(token)
  if (parts === undefined) return { ok: false, code: 'PREVIEW_LINK_INVALID' }
  if (!signatureMatches(secret, parts.body, parts.signature)) {
    return { ok: false, code: 'PREVIEW_LINK_INVALID' }
  }
  const payload = decodePayload(parts.body)
  if (payload === undefined || payload.jobId !== jobId) return { ok: false, code: 'PREVIEW_LINK_INVALID' }
  if (payload.expiresAtMs <= nowMs) return { ok: false, code: 'PREVIEW_LINK_EXPIRED' }
  return { ok: true, payload }
}
