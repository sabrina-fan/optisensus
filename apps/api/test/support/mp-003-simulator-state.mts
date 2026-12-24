import type { IncomingMessage } from 'node:http'
import { headerString } from './mp-003-simulator-shared.mts'
import type {
  Row,
  SimulatedExecution,
  SimulatorFaults,
  SimulatorProbeOverride,
  SimulatorRequestLog,
} from './mp-003-simulator-types.mts'

export type SimulatorState = {
  readonly requests: SimulatorRequestLog[]
  readonly executions: Map<string, SimulatedExecution>
  readonly byKey: Map<string, string>
  readonly faults: SimulatorFaults
  probeOverride?: SimulatorProbeOverride
  eventSeq: number
  reverseEvents: boolean
  appendEvent(execution: SimulatedExecution, type: string, payload: Row, attemptId?: string | null): void
  log(method: string, path: string, status: number | 'dropped', body: unknown, request: IncomingMessage): void
}

export function createSimulatorState(): SimulatorState {
  const requests: SimulatorRequestLog[] = []
  const executions = new Map<string, SimulatedExecution>()
  const byKey = new Map<string, string>()
  const faults: SimulatorFaults = {
    submitDrop: [],
    submitStatuses: [],
    probeStatuses: [],
    rateLimitRemaining: 0,
    lookupFaults: [],
  }
  const state: SimulatorState = {
    requests,
    executions,
    byKey,
    faults,
    eventSeq: 0,
    reverseEvents: false,
    appendEvent(execution, type, payload, attemptId = null) {
      state.eventSeq += 1
      execution.events.push({
        seq: state.eventSeq,
        type,
        attemptId,
        payload,
        createdAt: new Date().toISOString(),
      })
    },
    log(method, path, status, body, request) {
      requests.push({ method, path, status, body, traceId: headerString(request, 'x-trace-id') })
    },
  }
  return state
}
