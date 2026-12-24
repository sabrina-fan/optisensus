import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  validateJobRequestV3,
  validateMediaOutputForRequest,
  validateOutputForRequest,
  type ProbeResultV3,
} from '../src/mp-003-contract.ts'
import { mapPreviewTime, tailSelectionOf } from '../src/mp-003-preview.ts'
import { startMp003Simulator, type Mp003Simulator } from './support/mp-003-simulator.mts'
import {
  acceptedFrame,
  audioM4a,
  callerOf,
  clientFor,
  completedJob,
  concatCopy,
  concatTranscode,
  cropJob,
  mutable,
  probeValue,
  requireOutput,
  storedExecution,
  transcodeJob,
  v2TailPng,
  v2Timestamp,
} from './support/mp003-v3-fixtures.mts'

let simulator: Mp003Simulator

before(async () => {
  simulator = await startMp003Simulator()
})

after(async () => {
  await simulator?.close()
})

function assertProbeFields(value: ProbeResultV3): void {
  assert.equal(value.sourceObjectVersion, 'input-v1')
  assert.equal(value.width, 1920)
  assert.equal(value.height, 1080)
  assert.equal(value.codedWidth, 1920)
  assert.equal(value.codedHeight, 1080)
  assert.equal(value.rotation, 0)
  assert.equal(value.durationPts, 90_000)
  assert.equal(value.timeBaseNumerator, 1)
  assert.equal(value.timeBaseDenominator, 90_000)
  assert.equal(value.frameRateNumerator, 30)
  assert.equal(value.frameRateDenominator, 1)
  assert.equal(value.endConfirmed, true)
  assert.equal(value.hasAudio, true)
  assert.equal(value.videoCodec, 'h264')
  assert.equal(value.audioCodec, 'aac')
  assert.equal(value.formatName, 'mov,mp4,m4a,3gp,3g2,mj2')
}

test('非 CY 调用方核对探测结果与精确时间映射', async () => {
  const jm = clientFor(simulator, 'wb:jm')
  const value = await probeValue(jm, 'wb:jm')
  assertProbeFields(value)
  const mapped = mapPreviewTime(value, '1/2')
  assert.equal(mapped.ok, true)
  if (!mapped.ok) return
  assert.deepEqual(mapped.selection, {
    strategy: 'timestamp',
    point: { pts: 45_000, timeBaseNumerator: 1, timeBaseDenominator: 90_000 },
  })
  const tail = tailSelectionOf(value)
  assert.equal(tail.ok, true)
})

test('非 CY 调用方按映射时间点提交 v2 帧任务', async () => {
  const jm = clientFor(simulator, 'wb:jm')
  const value = await probeValue(jm, 'wb:jm')
  const mapped = mapPreviewTime(value, '1/2')
  assert.equal(mapped.ok, true)
  if (!mapped.ok) return
  const request = mutable(v2Timestamp)
  request.context.namespace = 'wb:jm'
  request.contractVersion = '0.2.0'
  request.idempotencyKey = 'v3-non-cy-jm-timestamp-1'
  request.selection = mapped.selection
  const id = await acceptedFrame(jm, request)
  simulator.complete(id)
  const state = await jm.getExecution(id, callerOf('wb:jm'), 'tenant-1')
  assert.equal(state.kind, 'found')
  if (state.kind !== 'found') return
  assert.equal(state.execution.status, 'succeeded')
  const output = state.execution.output
  if (output === undefined) throw new Error('帧输出缺失')
  assert.deepEqual(output.actual, mapped.selection.point)
  assert.deepEqual(validateOutputForRequest(output, request), [])
})

test('非 CY 调用方按精确尾帧提交 v2 PNG 任务', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const value = await probeValue(ic, 'wb:ic')
  const tail = tailSelectionOf(value)
  assert.equal(tail.ok, true)
  if (!tail.ok) return
  const request = mutable(v2TailPng)
  request.context.namespace = 'wb:ic'
  request.contractVersion = '0.2.0'
  request.idempotencyKey = 'v3-non-cy-ic-tail-1'
  request.selection = tail.selection
  const id = await acceptedFrame(ic, request)
  simulator.complete(id)
  const state = await ic.getExecution(id, callerOf('wb:ic'), 'tenant-1')
  assert.equal(state.kind, 'found')
  if (state.kind !== 'found') return
  assert.equal(state.execution.status, 'succeeded')
  const output = state.execution.output
  if (output === undefined) throw new Error('尾帧输出缺失')
  assert.equal(output.contentType, 'image/png')
  assert.deepEqual(validateOutputForRequest(output, request), [])
})

test('v3 音频提取对非 CY 调用方开放', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const audioRequest = mutable(audioM4a)
  audioRequest.idempotencyKey = 'v3-ic-audio-m4a-1'
  const audioExecution = await completedJob(simulator, ic, audioRequest)
  assert.equal(audioExecution.status, 'succeeded')
  assert.equal(audioExecution.assetVersionId, 'demo-001')
  assert.deepEqual(validateMediaOutputForRequest(audioExecution.output, audioRequest), [])
  const audioOutput = requireOutput(audioExecution)
  assert.equal(audioOutput.contentType, 'audio/mp4')
  assert.equal(audioOutput.format, 'm4a')
  assert.equal(audioOutput.width, undefined)
  assert.equal(audioOutput.height, undefined)
  assert.deepEqual(audioOutput.sourceObjectVersions, ['input-v1'])
  const audioUsage = await ic.getUsageV3(audioExecution.usageId, callerOf('wb:ic'), 'tenant-1')
  assert.equal(audioUsage.kind, 'found')
  if (audioUsage.kind !== 'found') return
  assert.equal(audioUsage.usage.state, 'settled')
  assert.equal(audioUsage.usage.quantity, 1)
  assert.equal(audioUsage.usage.executionId, audioExecution.executionId)

  const wavRequest = mutable(audioRequest)
  wavRequest.idempotencyKey = 'v3-ic-audio-wav-1'
  wavRequest.output = { format: 'wav', sampleRate: 48_000, channels: 2 }
  wavRequest.transfer.writeGrant = {
    ...wavRequest.transfer.writeGrant,
    url: 'https://cos.example.invalid/audio.wav',
    contentType: 'audio/wav',
  }
  assert.deepEqual(validateJobRequestV3(wavRequest), [])
  const wavExecution = await completedJob(simulator, ic, wavRequest)
  assert.deepEqual(validateMediaOutputForRequest(wavExecution.output, wavRequest), [])
  const wavOutput = requireOutput(wavExecution)
  assert.equal(wavOutput.contentType, 'audio/wav')
  assert.equal(wavOutput.format, 'wav')
})

test('v3 裁切、转码与拼接对非 CY 调用方开放', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const jm = clientFor(simulator, 'wb:jm')

  const cropRequest = mutable(cropJob)
  const cropExecution = await completedJob(simulator, jm, cropRequest)
  assert.deepEqual(validateMediaOutputForRequest(cropExecution.output, cropRequest), [])
  const cropOutput = requireOutput(cropExecution)
  assert.equal(cropOutput.width, 640)
  assert.equal(cropOutput.height, 360)
  assert.equal(cropOutput.contentType, 'video/mp4')
  assert.deepEqual(cropOutput.sourceObjectVersions, ['input-v1'])

  const transcodeRequest = mutable(transcodeJob)
  transcodeRequest.context.namespace = 'wb:jm'
  transcodeRequest.idempotencyKey = 'v3-jm-transcode-1'
  const transcodeExecution = await completedJob(simulator, jm, transcodeRequest)
  assert.deepEqual(validateMediaOutputForRequest(transcodeExecution.output, transcodeRequest), [])
  const transcodeOutput = requireOutput(transcodeExecution)
  assert.equal(transcodeOutput.width, 1280)
  assert.equal(transcodeOutput.height, 720)
  assert.equal(
    storedExecution(simulator, transcodeExecution.executionId).request.operation,
    'media.transcode',
  )

  const copyRequest = mutable(concatCopy)
  copyRequest.context.namespace = 'wb:ic'
  copyRequest.idempotencyKey = 'v3-ic-concat-copy-1'
  const copyExecution = await completedJob(simulator, ic, copyRequest)
  assert.deepEqual(validateMediaOutputForRequest(copyExecution.output, copyRequest), [])
  const copyOutput = requireOutput(copyExecution)
  assert.equal(copyOutput.width, 1920)
  assert.equal(copyOutput.height, 1080)
  assert.deepEqual(copyOutput.sourceObjectVersions, ['seg-1', 'seg-2'])
  assert.equal(copyOutput.durationPts, 2000)

  const transcodeConcatRequest = mutable(concatTranscode)
  const transcodeConcatExecution = await completedJob(simulator, ic, transcodeConcatRequest)
  assert.deepEqual(validateMediaOutputForRequest(transcodeConcatExecution.output, transcodeConcatRequest), [])
  const transcodeConcatOutput = requireOutput(transcodeConcatExecution)
  assert.equal(transcodeConcatOutput.width, 1280)
  assert.equal(transcodeConcatOutput.height, 720)
  assert.deepEqual(transcodeConcatOutput.sourceObjectVersions, ['seg-1', 'seg-2', 'seg-3'])
})
