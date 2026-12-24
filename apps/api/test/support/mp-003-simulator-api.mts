import assert from 'node:assert/strict'
import { MP003_PATHS, MP003_SDK_LOCK, MP003_V3_PATHS } from '../../src/mp-003-contract.ts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type { Mp003Simulator, Row, SimulatedExecution, SimulatorClaims } from './mp-003-simulator-types.mts'
import { synthesizeOutput, viewOf } from './mp-003-simulator-model.mts'
import { isRecord, isTerminalStatus, keyOf } from './mp-003-simulator-shared.mts'

function lookupByKey(
  state: SimulatorState,
  claims: Pick<SimulatorClaims, 'clientId' | 'environment' | 'tenantId' | 'ownerNamespace'>,
  idempotencyKey: string,
  operation = 'media.frame',
): SimulatedExecution | undefined {
  const executionId = state.byKey.get(
    keyOf({
      clientId: claims.clientId,
      environment: claims.environment ?? '',
      tenantId: claims.tenantId,
      ownerNamespace: claims.ownerNamespace,
      operation,
      idempotencyKey,
    }),
  )
  return executionId === undefined ? undefined : state.executions.get(executionId)
}

function submissionLogs(state: SimulatorState, idempotencyKey: string) {
  return state.requests.filter((entry) => {
    const body = entry.body
    return (
      entry.method === 'POST' &&
      (entry.path === MP003_PATHS.submit ||
        entry.path === MP003_PATHS.submitV1 ||
        entry.path === MP003_V3_PATHS.submit) &&
      isRecord(body) &&
      body.idempotencyKey === idempotencyKey
    )
  })
}

function progressExecution(state: SimulatorState, executionId: string, value: number): void {
  const execution = state.executions.get(executionId)
  if (execution === undefined || isTerminalStatus(execution.status)) return
  execution.status = 'running'
  execution.progress = Math.max(execution.progress, value)
  state.appendEvent(execution, 'progress', { progress: value, reported: value })
}

function completeExecution(state: SimulatorState, executionId: string, output?: Row): Row {
  const execution = state.executions.get(executionId)
  assert.ok(execution, `模拟执行不存在: ${executionId}`)
  if (isTerminalStatus(execution.status)) return viewOf(execution)
  const finalOutput = output ?? synthesizeOutput(execution)
  execution.status = 'succeeded'
  execution.progress = 100
  execution.output = finalOutput
  execution.usageState = 'settled'
  state.appendEvent(execution, 'succeeded', { progress: 100, output: finalOutput })
  return viewOf(execution)
}

function failExecution(state: SimulatorState, executionId: string, code: string, retryable = false): void {
  const execution = state.executions.get(executionId)
  if (execution === undefined || isTerminalStatus(execution.status)) return
  execution.status = 'failed'
  execution.error = { code, traceId: 'sim-trace', retryable }
  execution.usageState = 'released'
  state.appendEvent(execution, 'failed', { error: execution.error })
}

function cancelExecution(state: SimulatorState, executionId: string): void {
  const execution = state.executions.get(executionId)
  if (execution === undefined || isTerminalStatus(execution.status)) return
  execution.status = 'cancelled'
  execution.cancelRequested = true
  execution.usageState = 'released'
  state.appendEvent(execution, 'cancelled', { attemptId: null })
}

export function createSimulatorApi(
  state: SimulatorState,
  url: string,
  close: () => Promise<void>,
): Mp003Simulator {
  return {
    url,
    version: MP003_SDK_LOCK.version,
    requests: state.requests,
    executions: state.executions,
    faults: state.faults,
    lookupByKey: (claims, key, operation) => lookupByKey(state, claims, key, operation),
    executionOf: (executionId) => state.executions.get(executionId),
    submissionsFor: (key) => submissionLogs(state, key),
    dropNextReceiptAfterPersist: () => state.faults.submitDrop.push('after-persist'),
    dropNextBeforePersist: () => state.faults.submitDrop.push('before-persist'),
    rateLimitNextSubmits: (count) => {
      state.faults.rateLimitRemaining += count
    },
    failNextLookup: (kind) => state.faults.lookupFaults.push(kind),
    failAllLookups: (kind) => {
      if (kind === undefined) delete state.faults.lookupAlways
      else state.faults.lookupAlways = kind
    },
    failNextSubmit: (status, code, retryable = false) => {
      state.faults.submitStatuses.push({ status, code, retryable })
    },
    failNextProbe: (status, code, retryable = false) => {
      state.faults.probeStatuses.push({ status, code, retryable })
    },
    setProbeOverride: (override) => {
      if (override === undefined) delete state.probeOverride
      else state.probeOverride = override
    },
    progress: (executionId, value) => progressExecution(state, executionId, value),
    appendRawEvent: (executionId, type, payload) => {
      const execution = state.executions.get(executionId)
      if (execution !== undefined) state.appendEvent(execution, type, payload)
    },
    complete: (executionId, output) => completeExecution(state, executionId, output),
    fail: (executionId, code, retryable = false) => failExecution(state, executionId, code, retryable),
    cancel: (executionId) => cancelExecution(state, executionId),
    setUsageTotals: (executionId, totals) => {
      const execution = state.executions.get(executionId)
      if (execution === undefined) return
      execution.usageTotals = totals.map((entry) => ({ ...entry }))
    },
    setReverseEvents: (reverse) => {
      state.reverseEvents = reverse
    },
    resetRequests: () => {
      state.requests.length = 0
    },
    close,
  }
}
