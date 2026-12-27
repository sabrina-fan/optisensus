import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { TranscodeJobRequestV3 } from '../../src/mp-003-contract.ts'
import { markFailed, settleSuccess, synthesizeOutput, viewOf } from './mp-003-simulator-model.mts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import { isTerminalStatus } from './mp-003-simulator-shared.mts'
import { applyDeriveFixture } from './mp-003-simulator-derive.mts'
import { completeUploadedFrame } from './mp-003-simulator-frame.mts'
import type { Row, SimulatedExecution, TranscodeFixture } from './mp-003-simulator-types.mts'

function transcodeRequestOf(execution: SimulatedExecution): TranscodeJobRequestV3 | undefined {
  const request = execution.request
  if (!('operation' in request)) return undefined
  return request.operation === 'media.transcode' ? request : undefined
}

function fixtureDigest(
  execution: SimulatedExecution,
  request: TranscodeJobRequestV3,
  fixture: TranscodeFixture,
): string {
  if (fixture.sha256 !== undefined) return fixture.sha256
  const input = fixture.bytes ?? Buffer.from(`${execution.executionId}:${request.idempotencyKey}`, 'utf8')
  return createHash('sha256').update(input).digest('hex')
}

function fixtureOutput(
  execution: SimulatedExecution,
  request: TranscodeJobRequestV3,
  fixture: TranscodeFixture,
): Row {
  const bytes = fixture.bytes
  return {
    byteSize: fixture.byteSize ?? bytes?.length ?? 256,
    sha256: fixtureDigest(execution, request, fixture),
    contentType: fixture.contentType ?? request.transfer.writeGrant.contentType,
    objectVersion: `out-${execution.executionId}`,
    sourceObjectVersions: request.transfer.readGrants.map((grant) => grant.objectVersion),
    format: 'mp4',
    durationPts: fixture.durationPts ?? 1000,
    timeBaseNumerator: fixture.timeBaseNumerator ?? 1,
    timeBaseDenominator: fixture.timeBaseDenominator ?? 1000,
    width: fixture.width ?? request.output.width,
    height: fixture.height ?? request.output.height,
  }
}

async function uploadBytes(request: TranscodeJobRequestV3, fixture: TranscodeFixture): Promise<boolean> {
  if (fixture.bytes === undefined) return true
  try {
    const response = await fetch(request.transfer.writeGrant.url, {
      method: 'PUT',
      headers: { 'Content-Type': request.transfer.writeGrant.contentType },
      body: fixture.bytes as unknown as BodyInit,
    })
    return response.ok
  } catch {
    return false
  }
}

async function finishTranscode(
  state: SimulatorState,
  execution: SimulatedExecution,
  request: TranscodeJobRequestV3,
  fixture: TranscodeFixture,
): Promise<Row> {
  if (!(await uploadBytes(request, fixture))) {
    return markFailed(state, execution, 'SIMULATED_UPLOAD_FAILED', true)
  }
  return settleSuccess(state, execution, fixtureOutput(execution, request, fixture))
}

export async function applyTranscodeFixture(
  state: SimulatorState,
  execution: SimulatedExecution,
): Promise<void> {
  const fixture = state.transcodeFixtures.get(execution.assetVersionId)
  const request = transcodeRequestOf(execution)
  if (fixture === undefined || request === undefined) return
  if (fixture.fail !== undefined) {
    const fail = fixture.fail
    delete fixture.fail
    markFailed(state, execution, fail.code, fail.retryable ?? false)
    return
  }
  if (fixture.hold === true) return
  await finishTranscode(state, execution, request, fixture)
}

export async function completeUploadedExecution(state: SimulatorState, executionId: string): Promise<Row> {
  const execution = state.executions.get(executionId)
  assert.ok(execution, `模拟执行不存在: ${executionId}`)
  if (isTerminalStatus(execution.status)) {
    return viewOf(execution)
  }
  if (state.lostGrants.has(executionId)) return viewOf(execution)
  const derived = await applyDeriveFixture(state, execution, true)
  if (derived) return derived
  const frameResult = await completeUploadedFrame(state, execution)
  if (frameResult !== undefined) return frameResult
  const fixture = state.transcodeFixtures.get(execution.assetVersionId)
  const request = transcodeRequestOf(execution)
  if (fixture === undefined || request === undefined) {
    return settleSuccess(
      state,
      execution,
      synthesizeOutput(execution, state.probes.get(execution.assetVersionId)),
    )
  }
  if (fixture.fail !== undefined) {
    const fail = fixture.fail
    delete fixture.fail
    return markFailed(state, execution, fail.code, fail.retryable ?? false)
  }
  return finishTranscode(state, execution, request, fixture)
}
