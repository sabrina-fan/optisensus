import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { identityConfig } from './identity-http-fixtures.mts'
import { assertServiceClaims } from './mp-005-test-support.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import type { JmPaceMeasurementView, JmTaskView } from './jm-http-types.mts'

export function errorMessage(response: ApiResponse): string {
  const message = (response.body as { message?: unknown }).message
  return typeof message === 'string' ? message : ''
}

export function assertSegments(rows: Record<string, unknown>[], durations: number[]): void {
  assert.deepEqual(
    rows.map((row) => row.duration),
    durations,
  )
  rows.forEach((row, index) => {
    assert.equal(row.index, index + 1)
    assert.equal(row.status, 'draft')
    assert.equal(row.cost, 0)
    assert.equal(row.file, null)
    assert.equal(typeof row.text, 'string')
    assert.equal(typeof row.speech_rate, 'number')
  })
}

export function assertPlannedReadback(task: JmTaskView, expectedVersion: number): void {
  assert.equal(task.version, expectedVersion)
  assert.equal(task.duration_source, 'auto')
  assert.equal(task.expected_seconds, null)
  assert.deepEqual(task.timing, {
    source: '按文案与正常语速估算，完整句子优先',
    total_seconds: 100,
    segments: 4,
    speech_rate: 2,
  })
  assertSegments(task.segments, [30, 30, 30, 10])
  assert.equal(task.pace_profile, null)
  assert.equal(task.pace_analysis, null)
}

export function assertPaceProfile(task: JmTaskView, analysisId: string): void {
  assert.deepEqual(task.pace_profile, {
    speed: 4.55,
    sample_seconds: 3.3,
    spoken_characters: 15,
    source: '参考音频自然语速',
    note: '已排除明显长停顿；参考音频内容不作为台词',
    analysis_id: analysisId,
    profile_key: 'analysis-default',
  })
  assert.equal(task.pace_analysis?.analysis_id, analysisId)
  assert.equal(task.pace_analysis?.profile_key, 'analysis-default')
  const evidence = task.pace_analysis?.evidence
  assert.ok(evidence)
  assert.equal(evidence.schemaVersion, '1.0')
  const speechRate = evidence.speechRate as Record<string, unknown>
  assert.deepEqual(speechRate.value, 4.55)
  const voice = evidence.voice as Record<string, unknown>
  assert.deepEqual((voice.intervals as unknown[]).length, 2)
  const silence = evidence.silence as Record<string, unknown>
  assert.deepEqual((silence.intervals as unknown[]).length, 1)
}

export function assertPaceMeasurement(measurement: JmPaceMeasurementView, analysisId: string): void {
  assert.equal(measurement.status, 'succeeded')
  assert.equal(measurement.analysisId, analysisId)
  assert.equal(measurement.profileKey, 'analysis-default')
  assert.equal(measurement.speed, 4.55)
  assert.equal(measurement.spokenCharacters, 15)
  assert.equal(measurement.effectiveMs, 3300)
  assert.equal(measurement.errorCode, null)
  assert.equal(measurement.errorMessage, null)
  assert.deepEqual(Object.keys(measurement).sort(), [
    'analysisId',
    'createdAt',
    'effectiveMs',
    'errorCode',
    'errorMessage',
    'id',
    'profileKey',
    'speed',
    'spokenCharacters',
    'status',
    'taskId',
  ])
}

export function assertSpeechSubmit(base: NarrationBase, task: JmTaskView, before: number): void {
  const requests = base.simulator.requests.slice(before)
  const submit = requests.find((record) => record.method === 'POST' && record.path === '/v1/speech/analyses')
  assert.ok(submit, '应提交 MP-006-V 音频分析')
  assertServiceClaims(
    submit,
    base.group.namespace,
    base.group.account.userId,
    'platform.probe speech.execute',
  )
  const body = submit.body as Record<string, unknown>
  assert.equal(body.contractVersion, '0.5.0')
  const model = body.model as Record<string, unknown>
  assert.equal(model.purpose, 'speech.analyze')
  assert.equal(model.profileKey, 'analysis-default')
  assert.deepEqual(model.parameters, { language_hints: ['zh'] })
  assert.deepEqual(body.normalization, { sampleRate: 16000, channels: 1 })
  assert.deepEqual(body.analysis, { silence: { noiseDb: -40, minDurationMs: 1500 } })
  const source = body.source as Record<string, unknown>
  const grant = source.readGrant as Record<string, unknown>
  assert.equal(grant.sha256, task.media.voice?.sha256)
  assert.equal(grant.byteSize, task.media.voice?.byteSize)
  assert.ok(typeof grant.objectVersion === 'string' && grant.objectVersion.length > 0)
  assert.ok(typeof grant.url === 'string' && grant.url.length > 0)
  assert.ok(typeof grant.expiresAt === 'string' && Number.isFinite(Date.parse(grant.expiresAt)))
  assert.ok(typeof body.idempotencyKey === 'string')
  assert.match(body.idempotencyKey, /^jm_pace_/)
  const read = requests.find(
    (record) => record.method === 'GET' && record.path.startsWith('/v1/speech/analyses/'),
  )
  assert.ok(read, '应查询 MP-006-V 音频分析结果')
  assertServiceClaims(read, base.group.namespace, base.group.account.userId, 'platform.probe speech.read')
  assert.deepEqual(read.headers, {
    tenantId: identityConfig.tenantId,
    namespace: base.group.namespace,
    actorId: base.group.account.userId,
  })
}
