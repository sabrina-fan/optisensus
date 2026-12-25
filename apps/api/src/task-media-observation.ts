import type { LookupOutcome } from './mp-003-contract.js'
import type {
  CancelOutcome,
  EventsOutcome,
  GetOutcome,
  RenewOutcome,
  SubmitOutcome,
  UsageOutcome,
} from './mp-003-client-support.js'

export type Observation = {
  readonly outcome: 'ok' | 'error'
  readonly errorCode?: string
  readonly resultSummary?: Record<string, unknown>
}

export function errorCodeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_.-]{1,80}$/u.test(code) ? code : 'CLIENT_ERROR'
}

export function errorObservation(code: string, summary: Record<string, unknown> = {}): Observation {
  return { outcome: 'error', errorCode: code, resultSummary: summary }
}

function outputSummary(output: unknown): Record<string, unknown> {
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return {}
  const record = output as Record<string, unknown>
  const summary: Record<string, unknown> = {}
  for (const key of ['contentType', 'sha256', 'byteSize', 'width', 'height']) {
    const value = record[key]
    if (typeof value === 'string' || typeof value === 'number') summary[key] = value
  }
  return summary
}

export function classifySubmit(outcome: SubmitOutcome): Observation {
  if (outcome.kind === 'accepted') {
    return { outcome: 'ok', resultSummary: { executionId: outcome.executionId, status: 'accepted' } }
  }
  if (outcome.kind === 'conflict') {
    return errorObservation(outcome.code, { status: 'conflict' })
  }
  if (outcome.kind === 'rate_limited') {
    return errorObservation('RATE_LIMITED', { status: 'rate_limited', httpStatus: 429 })
  }
  if (outcome.kind === 'rejected') {
    return errorObservation(outcome.code, { status: 'rejected', httpStatus: outcome.status })
  }
  return errorObservation('SUBMIT_AMBIGUOUS', { status: outcome.reason })
}

export function classifyLookup(outcome: LookupOutcome): Observation {
  if (outcome.kind === 'found') {
    return {
      outcome: 'ok',
      resultSummary: {
        executionId: outcome.execution.executionId,
        status: outcome.execution.status,
        progress: outcome.execution.progress,
        usageId: outcome.execution.usageId,
      },
    }
  }
  if (outcome.kind === 'authoritative-not-accepted') {
    return { outcome: 'ok', resultSummary: { status: 'not_accepted', httpStatus: outcome.status } }
  }
  if (outcome.kind === 'not-found') {
    return errorObservation('LOOKUP_NOT_FOUND', { status: 'not_found', httpStatus: outcome.status })
  }
  if (outcome.kind === 'unknown') return errorObservation('LOOKUP_UNAVAILABLE', { status: 'unknown' })
  return errorObservation('LOOKUP_INVALID', { status: 'invalid' })
}

export function classifyGet(outcome: GetOutcome): Observation {
  if (outcome.kind === 'found') {
    const execution = outcome.execution
    return {
      outcome: 'ok',
      resultSummary: {
        executionId: execution.executionId,
        status: execution.status,
        progress: execution.progress,
        usageId: execution.usageId,
        ...outputSummary(execution.output),
      },
    }
  }
  if (outcome.kind === 'not_found') {
    return errorObservation('EXECUTION_NOT_FOUND', { status: 'not_found', httpStatus: 404 })
  }
  return errorObservation(outcome.code, {
    status: 'error',
    ...(outcome.status === null ? {} : { httpStatus: outcome.status }),
  })
}

export function classifyCancel(outcome: CancelOutcome): Observation {
  if (outcome.kind === 'accepted' || outcome.kind === 'not_found') {
    return { outcome: 'ok', resultSummary: { status: outcome.kind } }
  }
  return errorObservation(outcome.code, { status: 'error' })
}

export function classifyEvents(outcome: EventsOutcome): Observation {
  if (outcome.kind === 'events') {
    return { outcome: 'ok', resultSummary: { status: 'events', count: outcome.events.length } }
  }
  return errorObservation(outcome.code, { status: 'error' })
}

export function classifyRenew(outcome: RenewOutcome): Observation {
  if (outcome.kind === 'renewed') return { outcome: 'ok', resultSummary: { status: 'renewed' } }
  return errorObservation(outcome.code, { status: 'error' })
}

export function classifyUsage(outcome: UsageOutcome): Observation {
  if (outcome.kind === 'found') {
    return {
      outcome: 'ok',
      resultSummary: { usageId: outcome.usage.usageId, status: outcome.usage.state },
    }
  }
  return errorObservation(outcome.code, { status: 'error' })
}
