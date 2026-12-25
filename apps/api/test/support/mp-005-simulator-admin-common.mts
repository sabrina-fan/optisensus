import type { IncomingMessage, ServerResponse } from 'node:http'
import { assertIdentityHeaders, authenticate } from './mp-005-simulator-auth.mts'
import { readJson } from './mp-005-simulator-http.mts'
import {
  SIM005_VERSION,
  SimHttpError,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'

export const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
export const PROVIDER = /^[a-z][a-z0-9-]{0,31}$/u

export type AdminContext = {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly url: URL
  readonly record: SimRequestRecord
  readonly trace: { value: string }
}

export function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function invalid(): never {
  throw new SimHttpError(400, 'INVALID_REQUEST')
}

export function configInvalid(): never {
  throw new SimHttpError(400, 'MODEL_CONFIG_INVALID')
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function adminClaims(ctx: AdminContext) {
  const claims = authenticate(ctx.request, ctx.state, 'model.admin')
  assertIdentityHeaders(ctx.request, claims)
  ctx.record.claims = claims
  return claims
}

export function exactKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  const allowed = new Set([...required, ...optional])
  if (Object.keys(record).some((key) => !allowed.has(key))) invalid()
  if (required.some((key) => !Object.hasOwn(record, key))) invalid()
}

export function patternOf(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) invalid()
  return value
}

export function envelope(ctx: AdminContext, extra: Record<string, unknown>): Record<string, unknown> {
  return { contractVersion: SIM005_VERSION, traceId: ctx.trace.value, ...extra }
}

export async function bodyOf(ctx: AdminContext): Promise<unknown> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  return body
}
