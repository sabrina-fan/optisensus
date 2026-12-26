import { createHash } from 'node:crypto'
import type { FrameRequestV2, MediaTime } from '../../src/mp-003-contract.ts'
import {
  markFailed,
  settleSuccess,
  synthesizeOutput,
  syntheticFrameTiming,
} from './mp-003-simulator-model.mts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type { FrameFixture, Row, SimulatedExecution } from './mp-003-simulator-types.mts'

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function syntheticFrameBytes(executionId: string, idempotencyKey: string): Buffer {
  const seed = createHash('sha256').update(`${executionId}:${idempotencyKey}`).digest()
  return Buffer.concat([seed, seed, seed, seed])
}

function frameRequestOf(execution: SimulatedExecution): FrameRequestV2 | undefined {
  const request = execution.request
  return request.operation === 'media.frame' ? request : undefined
}

function fixtureDigest(
  execution: SimulatedExecution,
  request: FrameRequestV2,
  fixture: FrameFixture,
): string {
  if (fixture.sha256 !== undefined) return fixture.sha256
  const input = fixture.bytes ?? Buffer.from(`${execution.executionId}:${request.idempotencyKey}`, 'utf8')
  return createHash('sha256').update(input).digest('hex')
}

function requestSize(
  state: SimulatorState,
  execution: SimulatedExecution,
): { width: number; height: number } {
  const probe = state.probes.get(execution.assetVersionId)
  return {
    width: probe?.width ?? 1920,
    height: probe?.height ?? 1080,
  }
}

function fixtureTiming(
  state: SimulatorState,
  execution: SimulatedExecution,
  request: FrameRequestV2,
  fixture: FrameFixture,
): { actual: MediaTime; frameInterval?: { index: number; firstPts: number; endPts: number } } {
  if (fixture.actual !== undefined) {
    return {
      actual: fixture.actual,
      ...(fixture.frameInterval === undefined ? {} : { frameInterval: fixture.frameInterval }),
    }
  }
  const synthesized = syntheticFrameTiming(state.probes.get(execution.assetVersionId), request.selection)
  return {
    actual: synthesized.actual,
    ...(fixture.frameInterval !== undefined
      ? { frameInterval: fixture.frameInterval }
      : synthesized.frameInterval === undefined
        ? {}
        : { frameInterval: synthesized.frameInterval }),
  }
}

async function putFrameBytes(
  request: FrameRequestV2,
  bytes: Buffer,
): Promise<{ writeId: string; byteSize: number; sha256: string } | undefined> {
  try {
    const response = await fetch(request.transfer.writeGrant.url, {
      method: 'PUT',
      headers: { 'Content-Type': request.transfer.writeGrant.contentType },
      body: bytes as unknown as BodyInit,
    })
    if (!response.ok) return undefined
    const payload: unknown = await response.json()
    if (
      !isRecord(payload) ||
      typeof payload.writeId !== 'string' ||
      payload.writeId.length === 0 ||
      typeof payload.byteSize !== 'number' ||
      typeof payload.sha256 !== 'string' ||
      payload.sha256.length === 0
    ) {
      return undefined
    }
    return {
      writeId: payload.writeId,
      byteSize: payload.byteSize,
      sha256: payload.sha256,
    }
  } catch {
    return undefined
  }
}

async function prepareFrameOutput(
  state: SimulatorState,
  execution: SimulatedExecution,
  request: FrameRequestV2,
): Promise<void> {
  if (state.frameOutputMode !== 'write-grant') return
  const bytes = syntheticFrameBytes(execution.executionId, request.idempotencyKey)
  const uploaded = await putFrameBytes(request, bytes)
  if (uploaded === undefined) return
  const size = requestSize(state, execution)
  const timing = syntheticFrameTiming(state.probes.get(execution.assetVersionId), request.selection)
  execution.preparedOutput = {
    byteSize: uploaded.byteSize,
    sha256: uploaded.sha256,
    contentType: request.transfer.writeGrant.contentType,
    actual: timing.actual,
    ...(timing.frameInterval === undefined ? {} : { frameInterval: timing.frameInterval }),
    sourceObjectVersion: request.transfer.readGrants[0].objectVersion,
    objectVersion: uploaded.writeId,
    width: size.width,
    height: size.height,
  }
}

function fixtureSize(
  state: SimulatorState,
  execution: SimulatedExecution,
  fixture: FrameFixture,
): { width: number; height: number } {
  const probe = state.probes.get(execution.assetVersionId)
  return {
    width: fixture.width ?? probe?.width ?? 1920,
    height: fixture.height ?? probe?.height ?? 1080,
  }
}

function fixtureOutput(
  state: SimulatorState,
  execution: SimulatedExecution,
  request: FrameRequestV2,
  fixture: FrameFixture,
): Row {
  const timing = fixtureTiming(state, execution, request, fixture)
  return {
    byteSize: fixture.byteSize ?? fixture.bytes?.length ?? 128,
    sha256: fixtureDigest(execution, request, fixture),
    contentType: fixture.contentType ?? request.transfer.writeGrant.contentType,
    actual: timing.actual,
    ...(timing.frameInterval === undefined ? {} : { frameInterval: timing.frameInterval }),
    sourceObjectVersion: request.transfer.readGrants[0].objectVersion,
    objectVersion: `out-${execution.executionId}`,
    ...fixtureSize(state, execution, fixture),
  }
}

async function uploadBytes(request: FrameRequestV2, fixture: FrameFixture): Promise<boolean> {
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

async function finishFrame(
  state: SimulatorState,
  execution: SimulatedExecution,
  request: FrameRequestV2,
  fixture: FrameFixture,
): Promise<Row> {
  if (!(await uploadBytes(request, fixture))) {
    return markFailed(state, execution, 'SIMULATED_UPLOAD_FAILED', true)
  }
  return settleSuccess(state, execution, fixtureOutput(state, execution, request, fixture))
}

export async function applyFrameFixture(state: SimulatorState, execution: SimulatedExecution): Promise<void> {
  const request = frameRequestOf(execution)
  if (request === undefined) return
  const fixture = state.frameFixtures.get(execution.assetVersionId)
  if (fixture === undefined) {
    await prepareFrameOutput(state, execution, request)
    return
  }
  if (fixture.fail !== undefined) {
    const fail = fixture.fail
    delete fixture.fail
    markFailed(state, execution, fail.code, fail.retryable ?? false)
    return
  }
  if (fixture.hold === true) {
    fixture.onHeld?.(execution)
    return
  }
  await finishFrame(state, execution, request, fixture)
}

export async function completeUploadedFrame(
  state: SimulatorState,
  execution: SimulatedExecution,
): Promise<Row | undefined> {
  const request = frameRequestOf(execution)
  if (request === undefined) return undefined
  const fixture = state.frameFixtures.get(execution.assetVersionId)
  if (fixture === undefined) {
    return settleSuccess(
      state,
      execution,
      execution.preparedOutput ?? synthesizeOutput(execution, state.probes.get(execution.assetVersionId)),
    )
  }
  if (fixture.fail !== undefined) {
    const fail = fixture.fail
    delete fixture.fail
    return markFailed(state, execution, fail.code, fail.retryable ?? false)
  }
  return finishFrame(state, execution, request, fixture)
}
