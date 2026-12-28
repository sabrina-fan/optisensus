import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { assertJmError, assertJmSafe, taskOf } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import type { JmPaceMeasurementView, JmTaskView } from './jm-http-types.mts'
import {
  applyReadyLibrary,
  calibrateOf,
  calibrateTask,
  createSegTask,
  getTaskOf,
  legacyLongBody,
  listMeasurements,
  measurementsOf,
  planTask,
  segmentationBody,
  SCRIPT_LONG,
} from './jm-005-http-flow.mts'
import {
  assertPaceMeasurement,
  assertPaceProfile,
  assertSegments,
  assertSpeechSubmit,
  errorMessage,
} from './jm-005-http-scenario-asserts.mts'

async function createAutoPaceTask(
  base: NarrationBase,
  seed: number,
): Promise<{ created: JmTaskView; applied: JmTaskView }> {
  const created = taskOf(
    await createSegTask(
      base,
      segmentationBody({
        script: SCRIPT_LONG,
        speed: 6.3,
        duration_source: 'auto',
        expected_seconds: null,
      }),
    ),
    201,
  )
  const applied = await applyReadyLibrary(base, created.id, seed)
  return { created, applied }
}

export async function paceCalibrationScenario(base: NarrationBase): Promise<void> {
  const { created, applied } = await createAutoPaceTask(base, 71)
  assertSegments(created.segments, [29, 5])
  const before = base.simulator.requests.length
  const response = await calibrateTask(base, applied.id, { expectedVersion: applied.version })
  const calibrated = calibrateOf(response)
  assert.equal(calibrated.task.version, applied.version + 1)
  assert.equal(calibrated.task.speed, 4.55)
  assertSegments(calibrated.task.segments, [29, 15])
  assert.deepEqual(calibrated.task.timing, {
    source: '按文案与正常语速估算，完整句子优先',
    total_seconds: 44,
    segments: 2,
    speech_rate: 4.55,
  })
  const analysisId = calibrated.measurement.analysisId
  assert.ok(analysisId)
  assertPaceProfile(calibrated.task, analysisId)
  assertPaceMeasurement(calibrated.measurement, analysisId)
  assert.equal(calibrated.pace_profile.analysis_id, analysisId)
  assert.equal(calibrated.pace_analysis.analysis_id, analysisId)
  assert.ok(!response.text.includes('readGrant'))
  assert.ok(!response.text.includes('expiresAt'))
  assert.ok(!response.text.includes('objectVersion'))
  assert.ok(!response.text.includes('http://127.0.0.1'))
  assertSpeechSubmit(base, applied, before)
  const readback = taskOf(await getTaskOf(base, calibrated.task.id), 200)
  assert.equal(readback.version, calibrated.task.version)
  assert.equal(readback.speed, 4.55)
  assert.deepEqual(readback.segments, calibrated.task.segments)
  assert.deepEqual(readback.pace_profile, calibrated.task.pace_profile)
  assert.deepEqual(readback.pace_analysis, calibrated.task.pace_analysis)
  const measurements = measurementsOf(await listMeasurements(base, calibrated.task.id))
  assert.equal(measurements.length, 1)
  assertPaceMeasurement(measurements[0] as JmPaceMeasurementView, analysisId)
  assertJmSafe(response, base.group)
}

async function assertNoVoiceFailure(base: NarrationBase, applied: JmTaskView): Promise<void> {
  base.simulator.setAnalysisOutcome('review')
  try {
    const failed = await calibrateTask(base, applied.id, { expectedVersion: applied.version })
    assertJmError(failed, base.group, 422, 'JM_NO_VALID_VOICE')
    assert.equal(errorMessage(failed), '未检测到有效人声，请上传包含清晰口播的音色样本后再测量语速')
    const preserved = taskOf(await getTaskOf(base, applied.id), 200)
    assert.equal(preserved.version, applied.version)
    assert.equal(preserved.speed, 6.3)
    assert.deepEqual(preserved.segments, applied.segments)
    assert.deepEqual(preserved.timing, applied.timing)
    assert.equal(preserved.pace_profile, null)
    assert.equal(preserved.pace_analysis, null)
    const records = measurementsOf(await listMeasurements(base, applied.id))
    assert.equal(records.length, 1)
    assert.equal(records[0]?.status, 'rejected')
    assert.equal(records[0]?.errorCode, 'JM_NO_VALID_VOICE')
    assert.equal(records[0]?.errorMessage, errorMessage(failed))
    assert.equal(records[0]?.profileKey, 'analysis-default')
    assert.equal(records[0]?.speed, null)
    assert.equal(records[0]?.spokenCharacters, 0)
    assert.equal(records[0]?.effectiveMs, null)
    assert.ok(records[0]?.analysisId)
  } finally {
    base.simulator.setAnalysisOutcome(undefined)
  }
}

async function assertNoVoiceRecovered(base: NarrationBase, applied: JmTaskView): Promise<void> {
  const recovered = calibrateOf(await calibrateTask(base, applied.id, { expectedVersion: applied.version }))
  assert.equal(recovered.task.version, applied.version + 1)
  assert.equal(recovered.task.speed, 4.55)
  const records = measurementsOf(await listMeasurements(base, applied.id))
  assert.equal(records.length, 2)
  assert.equal(records[0]?.status, 'succeeded')
  assert.equal(records[1]?.status, 'rejected')
}

async function assertNoVoiceGuards(base: NarrationBase): Promise<void> {
  const noVoice = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const requestsBeforeMissing = base.simulator.requests.length
  const missing = await calibrateTask(base, noVoice.id, { expectedVersion: 1 })
  assertJmError(missing, base.group, 409, 'JM_VOICE_REQUIRED')
  assert.equal(errorMessage(missing), '请先上传音色参考音频')
  assert.equal(base.simulator.requests.length, requestsBeforeMissing)
  assert.equal(measurementsOf(await listMeasurements(base, noVoice.id)).length, 0)
  const locked = taskOf(
    await createSegTask(
      base,
      legacyLongBody({
        segments: [
          {
            index: 1,
            text: '锁定段落',
            duration: 5,
            speech_rate: 1,
            status: 'draft',
            cost: 0,
            file: 'old.mp4',
          },
        ],
      }),
    ),
    201,
  )
  const lockedCalibrate = await calibrateTask(base, locked.id, { expectedVersion: 1 })
  assertJmError(lockedCalibrate, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal(errorMessage(lockedCalibrate), '已有生成记录，不能重新规划语速')
  const lockedPlan = await planTask(base, locked.id, { expectedVersion: 1 })
  assertJmError(lockedPlan, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal(errorMessage(lockedPlan), '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留')
  assert.equal(base.simulator.requests.length, requestsBeforeMissing)
}

export async function noValidVoiceScenario(base: NarrationBase): Promise<void> {
  const { applied } = await createAutoPaceTask(base, 72)
  await assertNoVoiceFailure(base, applied)
  await assertNoVoiceRecovered(base, applied)
  await assertNoVoiceGuards(base)
}

function speechAnalysisRequests(
  base: NarrationBase,
  before: number,
): { submits: Record<string, unknown>[]; readIds: string[] } {
  const requests = base.simulator.requests.slice(before)
  const submits = requests
    .filter((record) => record.method === 'POST' && record.path === '/v1/speech/analyses')
    .map((record) => record.body as Record<string, unknown>)
  const readIds = requests
    .filter((record) => record.method === 'GET' && record.path.startsWith('/v1/speech/analyses/'))
    .map((record) => record.path.split('/').at(-1) ?? '')
  return { submits, readIds }
}

async function assertSingleCalibration(
  base: NarrationBase,
  responses: readonly ApiResponse[],
  appliedVersion: number,
  before: number,
): Promise<void> {
  assert.deepEqual(
    responses.map((response) => response.status).sort((left, right) => left - right),
    [200, 409],
  )
  const accepted = responses.find((response) => response.status === 200)
  const conflicted = responses.find((response) => response.status === 409)
  assert.ok(accepted && conflicted)
  const calibrated = calibrateOf(accepted)
  assert.equal(calibrated.task.version, appliedVersion + 1)
  assertJmError(conflicted, base.group, 409, 'JM_TASK_CONFLICT')
  const { submits, readIds } = speechAnalysisRequests(base, before)
  assert.equal(submits.length, 2)
  assert.equal(new Set(submits.map((body) => body.idempotencyKey)).size, 1)
  assert.equal(new Set(readIds).size, 1)
  const records = measurementsOf(await listMeasurements(base, calibrated.task.id))
  assert.equal(records.length, 1)
  assert.equal(records[0]?.status, 'succeeded')
}

export async function concurrentPaceCalibrationScenario(base: NarrationBase): Promise<void> {
  const { applied } = await createAutoPaceTask(base, 73)
  const before = base.simulator.requests.length
  base.simulator.setAnalysisDelayMs(500)
  try {
    const responses = await Promise.all([
      calibrateTask(base, applied.id, { expectedVersion: applied.version }),
      calibrateTask(base, applied.id, { expectedVersion: applied.version }),
    ])
    await assertSingleCalibration(base, responses, applied.version, before)
  } finally {
    base.simulator.setAnalysisDelayMs(0)
  }
}

async function calibrateOnce(base: NarrationBase, seed: number) {
  const { applied } = await createAutoPaceTask(base, seed)
  const before = base.simulator.requests.length
  const calibrated = calibrateOf(await calibrateTask(base, applied.id, { expectedVersion: applied.version }))
  return { applied, calibrated, before }
}

export async function paceModelPolicyScenario(base: NarrationBase): Promise<void> {
  const { applied } = await createAutoPaceTask(base, 74)
  base.simulator.loseNextSpeechResponseAfterCommit()
  const beforeFirst = base.simulator.requests.length
  const dropped = await calibrateTask(base, applied.id, { expectedVersion: applied.version })
  assertJmError(dropped, base.group, 502, 'JM_PACE_MEASURE_FAILED')
  const firstKey = speechAnalysisRequests(base, beforeFirst).submits[0]?.idempotencyKey
  assert.ok(firstKey)
  base.simulator.publish(base.group.namespace, 'analysis-default', {
    modelId: 'synthetic-speech-analysis-v2',
  })
  const beforeRetry = base.simulator.requests.length
  const retry = calibrateOf(await calibrateTask(base, applied.id, { expectedVersion: applied.version }))
  assert.ok(retry.measurement.analysisId)
  const retrySubmits = speechAnalysisRequests(base, beforeRetry).submits
  assert.equal(retrySubmits.length, 1)
  assert.notEqual(retrySubmits[0]?.idempotencyKey, firstKey, '模型配置变化后不得复用旧幂等键')
}

export async function paceAuthorizationPolicyScenario(base: NarrationBase): Promise<void> {
  const { applied, calibrated } = await calibrateOnce(base, 75)
  base.simulator.setAuthorization(base.group.namespace, 'analysis-default', 'revoked', null)
  const beforeRevoked = base.simulator.requests.length
  const revoked = await calibrateTask(base, applied.id, { expectedVersion: calibrated.task.version })
  assertJmError(revoked, base.group, 403, 'JM_AUTHORIZATION_REVOKED')
  assert.equal(speechAnalysisRequests(base, beforeRevoked).submits.length, 0)
  const records = measurementsOf(await listMeasurements(base, applied.id))
  assert.ok(records.some((record) => record.errorCode === 'JM_AUTHORIZATION_REVOKED'))
  base.simulator.setAuthorization(base.group.namespace, 'analysis-default', 'active', null)
  const beforeRestored = base.simulator.requests.length
  const restored = calibrateOf(
    await calibrateTask(base, applied.id, { expectedVersion: calibrated.task.version }),
  )
  assert.ok(restored.measurement.analysisId)
  assert.equal(speechAnalysisRequests(base, beforeRestored).submits.length, 1)
}

export function publishPaceLanguage(base: NarrationBase, name: string) {
  base.simulator.publish(base.group.namespace, 'analysis-default', {
    provider: 'speech-analysis',
    capabilities: ['speech.analysis'],
    parameters: { [name]: { type: 'string' } },
  })
}

export async function paceLanguageScenario(base: NarrationBase): Promise<void> {
  const { applied } = await createAutoPaceTask(base, 76)
  const measure = (task: JmTaskView) => calibrateTask(base, task.id, { expectedVersion: task.version })
  const before = base.simulator.requests.length
  publishPaceLanguage(base, 'language_hints')
  const first = calibrateOf(await measure(applied))
  base.simulator.publish(base.group.namespace, 'analysis-default', { parameters: {} })
  const second = calibrateOf(await measure(first.task))
  base.simulator.publish(base.group.namespace, 'analysis-default', {
    parameters: { language: { type: 'enum', enum: ['en'] } },
  })
  assertJmError(await measure(second.task), base.group, 400, 'JM_MODEL_PARAMETERS_INVALID')
  const { submits } = speechAnalysisRequests(base, before)
  const parameters = submits.map(({ model }) => (model as Record<string, unknown>).parameters)
  assert.deepEqual(parameters, [{ language_hints: 'zh' }, {}])
}
