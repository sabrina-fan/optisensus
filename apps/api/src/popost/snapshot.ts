import { digestOf } from './canonical.ts'
import type { PopostEngineId, PopostRenderKind, PopostSnapshot, PopostSpec } from './types.ts'

export const POPOST_SNAPSHOT_FORMAT = 'optisensus.popost@1'
export const POPOST_TEMPLATE = { id: 'popost-scenes', version: 1 } as const

export function buildSnapshot(name: string, spec: PopostSpec): PopostSnapshot {
  return { format: POPOST_SNAPSHOT_FORMAT, name, spec }
}

export function snapshotDigestOf(snapshot: PopostSnapshot): string {
  return digestOf(snapshot)
}

export function projectRequestHash(input: { name: string; snapshotDigest: string }): string {
  return digestOf({ name: input.name, snapshotDigest: input.snapshotDigest })
}

export function renderRequestHash(input: {
  snapshotDigest: string
  engine: PopostEngineId
  kind: PopostRenderKind
}): string {
  return digestOf(input)
}

export function popostPlanDigest(input: {
  snapshotDigest: string
  engine: PopostEngineId
  kind: PopostRenderKind
}): string {
  return digestOf({
    template: POPOST_TEMPLATE,
    snapshotDigest: input.snapshotDigest,
    engine: input.engine,
    kind: input.kind,
  })
}
