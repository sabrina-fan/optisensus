import type {
  ExecutionV2,
  ExecutionV3,
  FrameRequestV2,
  PlatformContext,
  PlatformEvent,
  ProbeResultV3,
} from './mp-003-contract.ts'
import type { ExecutionV31 } from './mp-003-contract-v31.ts'

export type MediaCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
  readonly traceId: string
}

export type SubmitOutcome =
  | { readonly kind: 'accepted'; readonly executionId: string }
  | { readonly kind: 'conflict'; readonly code: string }
  | { readonly kind: 'rate_limited'; readonly code: 'RATE_LIMITED'; readonly retryable: true }
  | { readonly kind: 'rejected'; readonly status: number; readonly code: string; readonly retryable: boolean }
  | { readonly kind: 'ambiguous'; readonly reason: 'timeout' | 'unavailable' | 'invalid-response' }

export type GetOutcome =
  | { readonly kind: 'found'; readonly execution: ExecutionV2 }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type GetOutcomeV3 =
  | { readonly kind: 'found'; readonly execution: ExecutionV3 }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type GetOutcomeV31 =
  | { readonly kind: 'found'; readonly execution: ExecutionV31 }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type ProbeOutcomeV3 =
  | { readonly kind: 'found'; readonly value: ProbeResultV3 }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type EventsOutcome =
  | { readonly kind: 'events'; readonly events: readonly PlatformEvent[] }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type CancelOutcome =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type RenewOutcome =
  | { readonly kind: 'renewed'; readonly authorizationExpiresAt: string }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type UsageOutcome =
  | {
      readonly kind: 'found'
      readonly usage: {
        readonly usageId: string
        readonly executionId: string
        readonly assetVersionId: string
        readonly state: string
        readonly quantity: number
      }
    }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type UsageTotal = {
  readonly unit: string
  readonly measured: number | null
  readonly estimated: number | null
  readonly unknownCount: number
}

export type UsageDetail = {
  readonly usageId: string
  readonly executionId: string
  readonly assetVersionId: string
  readonly state: string
  readonly quantity: number
  readonly totals: readonly UsageTotal[]
}

export type UsageDetailOutcome =
  | { readonly kind: 'found'; readonly detail: UsageDetail }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type LegacyLookupRequest = {
  readonly contractVersion: '0.1.0'
  readonly context: PlatformContext
  readonly idempotencyKey: string
}

type LegacyReadGrantV1 = {
  readonly role: string
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
}

export type LegacyFrameRequestV1 = {
  readonly contractVersion: '0.1.0'
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly assetVersionId: string
  readonly transfer: {
    readonly readGrants: readonly [LegacyReadGrantV1]
    readonly writeGrant: FrameRequestV2['transfer']['writeGrant']
  }
  readonly mode: 'timestamp' | 'tail'
  readonly timeMs?: number
}

export type LegacyExecutionV1 = {
  readonly executionId: string
  readonly status: string
  readonly progress: number
  readonly output?: { readonly byteSize: number; readonly sha256: string; readonly contentType: string }
  readonly error?: { readonly code: string; readonly traceId: string; readonly retryable: boolean }
}

export type LegacyLookupOutcome =
  | { readonly kind: 'found'; readonly execution: LegacyExecutionV1 }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'unknown' }

export type ProbeResult = {
  readonly assetVersionId: string
  readonly sourceObjectVersion: string
  readonly width: number
  readonly height: number
  readonly firstPts: number
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
}

export type ProbeOutcome =
  | { readonly kind: 'found'; readonly value: ProbeResult }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type ParsedResponse = {
  readonly status: number
  readonly body: unknown
  readonly text: string
  readonly contentType: string
}
