import type { IncomingMessage } from 'node:http'
import { headerString } from './mp-003-simulator-shared.mts'
import type {
  Mp003SimulatorOptions,
  FrameFixture,
  DeriveFixture,
  ProbeFixture,
  Row,
  SimulatedExecution,
  SimulatorFaults,
  SimulatorProbeOverride,
  SimulatorRequestLog,
  TranscodeFixture,
} from './mp-003-simulator-types.mts'

export type SimulatorState = {
  readonly requests: SimulatorRequestLog[]
  readonly executions: Map<string, SimulatedExecution>
  readonly byKey: Map<string, string>
  readonly lostGrants: Set<string>
  readonly faults: SimulatorFaults
  readonly probes: Map<string, ProbeFixture>
  readonly transcodeFixtures: Map<string, TranscodeFixture>
  readonly deriveFixtures: Map<string, DeriveFixture>
  readonly frameFixtures: Map<string, FrameFixture>
  readonly allowLoopbackHttpGrants: boolean
  readonly frameOutputMode: 'synthetic' | 'write-grant'
  probeOverride?: SimulatorProbeOverride
  eventSeq: number
  usageDetailDelayMs: number
  reverseEvents: boolean
  appendEvent(execution: SimulatedExecution, type: string, payload: Row, attemptId?: string | null): void
  log(method: string, path: string, status: number | 'dropped', body: unknown, request: IncomingMessage): void
}

export function createSimulatorState(options: Mp003SimulatorOptions = {}): SimulatorState {
  const requests: SimulatorRequestLog[] = []
  const executions = new Map<string, SimulatedExecution>()
  const byKey = new Map<string, string>()
  const faults: SimulatorFaults = {
    submitDrop: [],
    cancelDelays: [],
    submitDelays: [],
    submitStatuses: [],
    probeStatuses: [],
    rateLimitRemaining: 0,
    lookupFaults: [],
    getFaults: [],
  }
  const state: SimulatorState = {
    requests,
    executions,
    byKey,
    lostGrants: new Set<string>(),
    faults,
    probes: new Map(),
    transcodeFixtures: new Map(),
    deriveFixtures: new Map(),
    frameFixtures: new Map(),
    allowLoopbackHttpGrants: options.allowLoopbackHttpGrants === true,
    frameOutputMode: options.frameOutputMode ?? 'synthetic',
    eventSeq: 0,
    usageDetailDelayMs: 0,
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
