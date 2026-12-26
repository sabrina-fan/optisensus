import { digestOf } from '../popost/canonical.ts'
import type { PopostEngineId } from '../popost/types.ts'
import type { RemakePlanSnapshot, RemakeRunKind } from './types.ts'

export const REMAKE_PLAN_FORMAT = 'optisensus.remake-plan@1'
export const REMAKE_TEMPLATE = { id: 'remake-replica', version: 1 } as const

export function snapshotDigestOf(snapshot: RemakePlanSnapshot): string {
  return digestOf(snapshot)
}

export function planRequestHash(input: {
  readonly fontFamily?: string
  readonly speechProfileKey?: string
  readonly ocrProfileKey?: string
  readonly speechOptions?: Record<string, unknown>
  readonly referenceId: string
  readonly name: string
  readonly cuts?: readonly number[]
  readonly depthJobId?: string | null
  readonly requireDepth?: boolean
}): string {
  return digestOf({
    referenceId: input.referenceId,
    ...(input.fontFamily && input.fontFamily !== 'Noto Sans CJK SC' ? { fontFamily: input.fontFamily } : {}),
    ocrProfileKey: input.ocrProfileKey,
    speechProfileKey: input.speechProfileKey,
    speechOptions: input.speechOptions,
    name: input.name,
    cuts: input.cuts ?? null,
    depthJobId: input.depthJobId ?? null,
    requireDepth: input.requireDepth === true,
  })
}

export function runRequestHash(input: {
  readonly snapshotDigest: string
  readonly engine: PopostEngineId
  readonly kind: RemakeRunKind
  readonly version: number
}): string {
  return digestOf(input)
}

export function runPlanDigest(input: {
  readonly snapshotDigest: string
  readonly engine: PopostEngineId
  readonly kind: RemakeRunKind
}): string {
  return digestOf({
    template: REMAKE_TEMPLATE,
    snapshotDigest: input.snapshotDigest,
    engine: input.engine,
    kind: input.kind,
  })
}
