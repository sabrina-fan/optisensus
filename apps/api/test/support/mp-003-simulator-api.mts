import assert from 'node:assert/strict'
import { MP003_PATHS, MP003_SDK_LOCK, MP003_V3_PATHS } from '../../src/mp-003-contract.ts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type { Mp003Simulator, Row, SimulatedExecution, SimulatorClaims } from './mp-003-simulator-types.mts'
import { markFailed, settleSuccess, synthesizeOutput, viewOf } from './mp-003-simulator-model.mts'
import { deriveKey, requiresDerivedWrite } from './mp-003-simulator-derive.mts'
import { completeUploadedExecution } from './mp-003-simulator-transcode.mts'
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
  if (state.lostGrants.has(executionId)) return
  execution.status = 'running'
  execution.progress = Math.max(execution.progress, value)
  state.appendEvent(execution, 'progress', { progress: value, reported: value })
}

function completeExecution(state: SimulatorState, executionId: string, output?: Row): Row {
  const execution = state.executions.get(executionId)
  assert.ok(execution, `模拟执行不存在: ${executionId}`)
  if (isTerminalStatus(execution.status)) return viewOf(execution)
  if (state.lostGrants.has(executionId)) return viewOf(execution)
  if (requiresDerivedWrite(state, execution.request)) throw new Error('派生任务必须使用 completeUploaded')
  if (output === undefined) {
    return settleSuccess(
      state,
      execution,
      execution.preparedOutput ?? synthesizeOutput(execution, state.probes.get(execution.assetVersionId)),
    )
  }
  const preparedVersion = execution.preparedOutput?.objectVersion
  const settled =
    !Object.hasOwn(output, 'objectVersion') &&
    isRecord(execution.preparedOutput) &&
    typeof preparedVersion === 'string'
      ? { ...output, objectVersion: preparedVersion }
      : output
  return settleSuccess(state, execution, settled)
}

function failExecution(state: SimulatorState, executionId: string, code: string, retryable = false): void {
  const execution = state.executions.get(executionId)
  if (execution === undefined || isTerminalStatus(execution.status)) return
  markFailed(state, execution, code, retryable)
}

function cancelExecution(state: SimulatorState, executionId: string): void {
  const execution = state.executions.get(executionId)
  if (execution === undefined || isTerminalStatus(execution.status)) return
  execution.status = 'cancelled'
  execution.cancelRequested = true
  execution.usageState = 'released'
  state.appendEvent(execution, 'cancelled', { attemptId: null })
}

function faultControls(state: SimulatorState) {
  return {
    dropNextReceiptAfterPersist: () => state.faults.submitDrop.push('after-persist'),
    dropNextBeforePersist: () => state.faults.submitDrop.push('before-persist'),
    delayNextCancel: (milliseconds: number) => {
      state.faults.cancelDelays.push(Math.max(0, Math.floor(milliseconds)))
    },
    delayNextSubmit: (milliseconds: number) => {
      state.faults.submitDelays.push(Math.max(0, Math.floor(milliseconds)))
    },
    holdNextSubmitBeforePersist: (hold: () => Promise<void>) => {
      state.faults.holdNextSubmitBeforePersist = hold
    },
    loseGrants: (executionId?: string) => {
      if (executionId !== undefined) {
        state.lostGrants.add(executionId)
        return
      }
      for (const id of state.executions.keys()) state.lostGrants.add(id)
    },
    rateLimitNextSubmits: (count: number) => {
      state.faults.rateLimitRemaining += count
    },
    failNextLookup: (kind: '404' | '503' | 'timeout') => state.faults.lookupFaults.push(kind),
    failAllLookups: (kind: '404' | '503' | 'timeout' | undefined) => {
      if (kind === undefined) delete state.faults.lookupAlways
      else state.faults.lookupAlways = kind
    },
    failNextGet: (kind: '404' | '503' | 'timeout') => state.faults.getFaults.push(kind),
    failAllGets: (kind: '404' | '503' | 'timeout' | undefined) => {
      if (kind === undefined) delete state.faults.getAlways
      else state.faults.getAlways = kind
    },
    failNextSubmit: (status: number, code: string, retryable = false) => {
      state.faults.submitStatuses.push({ status, code, retryable })
    },
    failNextProbe: (status: number, code: string, retryable = false) => {
      state.faults.probeStatuses.push({ status, code, retryable })
    },
    setProbeOverride: (override: Parameters<Mp003Simulator['setProbeOverride']>[0]) => {
      if (override === undefined) delete state.probeOverride
      else state.probeOverride = override
    },
  }
}

function fixtureControls(state: SimulatorState) {
  return {
    setProbe: (assetVersionId: string, fixture: Parameters<Mp003Simulator['setProbe']>[1]) => {
      state.probes.set(assetVersionId, { ...fixture })
    },
    setTranscodeFixture: (
      assetVersionId: string,
      fixture: Parameters<Mp003Simulator['setTranscodeFixture']>[1],
    ) => {
      state.transcodeFixtures.set(assetVersionId, { ...fixture })
    },
    clearTranscodeFixture: (assetVersionId: string) => {
      state.transcodeFixtures.delete(assetVersionId)
    },
    setDeriveFixture: (id: string, fixture: Parameters<Mp003Simulator['setDeriveFixture']>[1]) => {
      state.deriveFixtures.set(deriveKey(id, fixture.output), {
        ...fixture,
        bytes: Buffer.from(fixture.bytes),
      })
    },
    setFrameFixture: (assetVersionId: string, fixture: Parameters<Mp003Simulator['setFrameFixture']>[1]) => {
      state.frameFixtures.set(assetVersionId, { ...fixture })
    },
    clearFrameFixture: (assetVersionId: string) => {
      state.frameFixtures.delete(assetVersionId)
    },
  }
}

function stateControls(state: SimulatorState) {
  return {
    setUsageTotals: (executionId: string, totals: Parameters<Mp003Simulator['setUsageTotals']>[1]) => {
      const execution = state.executions.get(executionId)
      if (execution === undefined) return
      execution.usageTotals = totals.map((entry) => ({ ...entry }))
    },
    setUsageDetailDelay: (milliseconds: number) => {
      state.usageDetailDelayMs = Math.max(0, Math.floor(milliseconds))
    },
    setReverseEvents: (reverse: boolean) => {
      state.reverseEvents = reverse
    },
    resetRequests: () => {
      state.requests.length = 0
    },
  }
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
    ...faultControls(state),
    progress: (executionId, value) => progressExecution(state, executionId, value),
    appendRawEvent: (executionId, type, payload) => {
      const execution = state.executions.get(executionId)
      if (execution !== undefined) state.appendEvent(execution, type, payload)
    },
    ...fixtureControls(state),
    complete: (executionId, output) => completeExecution(state, executionId, output),
    completeUploaded: (executionId) => completeUploadedExecution(state, executionId),
    fail: (executionId, code, retryable = false) => failExecution(state, executionId, code, retryable),
    cancel: (executionId) => cancelExecution(state, executionId),
    ...stateControls(state),
    close,
  }
}
