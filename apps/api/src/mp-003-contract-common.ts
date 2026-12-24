import { createHash } from 'node:crypto'

export type PlatformContext = {
  readonly clientId: string
  readonly environment: string
  readonly tenantId: string
  readonly namespace: string
  readonly actorId: string
  readonly traceId: string
}

export type MediaTime = {
  readonly pts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
}

export type SelectionPolicy =
  | { readonly strategy: 'timestamp'; readonly point: MediaTime }
  | { readonly strategy: 'head' }
  | { readonly strategy: 'tail' }

export type OutputSizing =
  | { readonly mode: 'long-edge'; readonly maxLongEdge: number }
  | { readonly mode: 'box'; readonly maxWidth: number; readonly maxHeight: number }
  | { readonly mode: 'source' }

export type OutputSpec = {
  readonly format: 'jpeg' | 'png'
  readonly sizing: OutputSizing
  readonly quality?: number
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalize(value[key])]),
    )
  }
  return value
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}
