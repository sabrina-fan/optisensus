import { once } from 'node:events'
import { analysis, transcription, calls, intercept, recoveryProxy } from './qa-spjm-proxy.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import assert from 'node:assert/strict'
import { createTestFlowContext, startApiHttpTestEnvironment } from './api-http-test-env.mts'
import { taskOf, assertJmError, jmSend, jmTaskPath } from './jm-http-flow.mts'
import { repeatedTenSecondTimeline, tenSecondDurationPts } from './jm-004-transcription-fixtures.mts'
import {
  applyReadyLibrary,
  calibrateOf,
  calibrateTask,
  createSegTask,
  getTaskOf,
  legacyLongBody,
  listMeasurements,
  measurementsOf,
  segmentationBase,
} from './jm-005-http-flow.mts'

const profileKey = 'test-file-pace'

function seedAsr(base: NarrationBase) {
  const sim = base.simulator
  sim.seedProfile(base.group.namespace, {
    profileKey,
    purpose: 'speech.transcribe',
    provider: 'bailian',
    capabilities: ['audio.transcribe'],
    displayName: '合成百炼档案',
    modelId: 'synthetic-file-pace-v1',
    parameters: {
      language_hints: { type: 'string', required: true, default: 'zh' },
      sample_rate: { type: 'integer', required: false, default: 16000 },
    },
  })
  sim.setSpeechScenario({
    submitStatus: 'transcribing',
    steps: ['succeeded'],
    timeline: repeatedTenSecondTimeline(),
    durationPts: tenSecondDurationPts,
  })
}

async function checkAccess(base: NarrationBase, id: string, version: number) {
  const sim = base.simulator
  const ns = base.group.namespace
  const measure = () => calibrateTask(base, id, { expectedVersion: version })
  sim.setAuthorization(ns, profileKey, 'revoked', null)
  assertJmError(await measure(), base.group, 403, 'JM_AUTHORIZATION_REVOKED')
  sim.setAuthorization(ns, profileKey, 'active', null)
  sim.publish(ns, profileKey, { provider: 'http' })
  assertJmError(await measure(), base.group, 409, 'JM_MODEL_UNAVAILABLE')
  sim.publish(ns, profileKey, { provider: 'bailian', capabilities: ['text.generate'] })
  assertJmError(await measure(), base.group, 409, 'JM_MODEL_UNAVAILABLE')
  assert.equal(
    sim.requests.some((r) => r.path.startsWith('/v1/speech/')),
    false,
  )
  sim.publish(ns, profileKey, { capabilities: ['audio.transcribe'] })
}

function checkSingleOrder(sim: NarrationBase['simulator']) {
  const sends = sim.requests.filter((r) => r.method === 'POST' && [transcription, analysis].includes(r.path))
  assert.deepEqual(
    sends.map((r) => r.path),
    [transcription],
  )
  assert.partialDeepStrictEqual(sends[0]!.body, {
    model: {
      purpose: 'speech.transcribe',
      profileKey,
      parameters: { language_hints: 'zh', sample_rate: 16000 },
    },
  })
}

export async function filePaceScenario() {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '百炼校速',
    models: true,
    extraEnv: { OPTISENSUS_FILE_ASR_PROFILE: profileKey },
  })
  try {
    const sim = env.modelsSimulator!
    const base = await segmentationBase(createTestFlowContext(env), sim, 'file-pace')
    seedAsr(base)
    const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
    const applied = await applyReadyLibrary(base, id, 81)
    const measure = (expectedVersion: number) => calibrateTask(base, id, { expectedVersion })
    const ns = base.group.namespace
    await checkAccess(base, id, applied.version)
    const path = jmTaskPath(base.group, base.project.id) + '/' + id + '/pace-measurements'
    const preview = calibrateOf(
      await jmSend(base.ctx, base.group, 'POST', path, { expectedVersion: applied.version }),
    )
    assert.equal(preview.task.speed, applied.speed)
    assert.deepEqual(preview.task.segments, applied.segments)
    await env.restart()
    base.ctx = createTestFlowContext(env)
    const first = calibrateOf(await measure(preview.task.version))
    assert.equal(first.measurement.analysisId, preview.measurement.analysisId)
    assert.equal(first.measurement.profileKey, profileKey)
    assert.equal(first.task.speed, 3.09)
    assert.equal(first.measurement.spokenCharacters, 30)
    assert.equal(first.measurement.effectiveMs, 9720)
    assert.equal(first.task.script, applied.script)
    assert.ok(!('voice' in first.pace_analysis.evidence))
    assert.ok(!('localVoice' in first.pace_analysis.evidence))
    assert.deepEqual(taskOf(await getTaskOf(base, id), 200).pace_analysis, first.pace_analysis)
    const again = calibrateOf(await measure(first.task.version))
    assert.equal(again.measurement.analysisId, first.measurement.analysisId)
    assert.equal(again.task.version, first.task.version)
    sim.setAuthorization(ns, profileKey, 'revoked', null)
    assertJmError(await measure(first.task.version), base.group, 403, 'JM_AUTHORIZATION_REVOKED')
    sim.setAuthorization(ns, profileKey, 'active', null)
    sim.publish(ns, profileKey, { modelId: 'synthetic-file-pace-v2' })
    assertJmError(await measure(first.task.version), base.group, 409, 'JM_MODEL_CONFIG_CHANGED')
    checkSingleOrder(sim)
    await emptyTimeline(base)
    await outsideDuration(base)
  } finally {
    await env.stop()
  }
}

async function emptyTimeline(base: NarrationBase) {
  const sim = base.simulator
  sim.setSpeechScenario({
    submitStatus: 'succeeded',
    timeline: {
      ...repeatedTenSecondTimeline(),
      text: '',
      simplifiedText: '',
      normalizedText: '',
      sentences: [],
      sentenceCount: 0,
      wordCount: 0,
    },
    durationPts: tenSecondDurationPts,
  })
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const applied = await applyReadyLibrary(base, id, 85)
  const start = sim.requests.length
  const response = await calibrateTask(base, id, { expectedVersion: applied.version })
  assertJmError(response, base.group, 422, 'JM_NO_VALID_VOICE')
  assert.match(response.text, /待核/u)
  assert.deepEqual(taskOf(await getTaskOf(base, id), 200), applied)
  assert.equal(measurementsOf(await listMeasurements(base, id))[0]?.status, 'rejected')
  const retry = await calibrateTask(base, id, { expectedVersion: applied.version })
  assertJmError(retry, base.group, 422, 'JM_NO_VALID_VOICE')
  assert.equal(measurementsOf(await listMeasurements(base, id)).length, 1)
  assert.equal(
    sim.requests.slice(start).filter((r) => r.path === transcription && r.method === 'POST').length,
    1,
  )
}

async function outsideDuration(base: NarrationBase) {
  base.simulator.setSpeechScenario({
    submitStatus: 'succeeded',
    timeline: repeatedTenSecondTimeline(),
    durationPts: tenSecondDurationPts / 2,
  })
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const applied = await applyReadyLibrary(base, id, 86)
  const response = await calibrateTask(base, id, { expectedVersion: applied.version })
  assert.equal(response.status, 422)
  assertJmError(response, base.group, 422, 'JM_PACE_UNRELIABLE')
  assert.match(response.text, /待核/u)
  assert.deepEqual(taskOf(await getTaskOf(base, id), 200), applied)
}

async function crashRecovery(base: NarrationBase, env: ApiHttpTestEnvironment) {
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const { version } = await applyReadyLibrary(base, id, 84)
  const send = () => calibrateTask(base, id, { expectedVersion: version })
  const start = calls.length
  intercept.drop = transcription
  intercept.crash = true
  const stopped = once(env.running.child, 'exit', { signal: AbortSignal.timeout(15000) })
  await Promise.all([stopped, send().catch(() => undefined)])
  assert.equal(intercept.crash, false)
  await env.restart()
  base.ctx = createTestFlowContext(env)
  const retry = calls.length
  assert.equal(calibrateOf(await send()).task.speed, 3.09)
  assert.equal(calls.slice(start).filter((c) => c === 'POST ' + transcription).length, 1)
  assert.ok(calls.slice(retry).includes('POST ' + transcription + '/lookup'))
  assert.ok(!calls.slice(retry).some((c) => c.endsWith('read-grants')))
}

export async function fileRecoveryScenario() {
  let env: ApiHttpTestEnvironment | undefined
  const proxy = recoveryProxy(() => env!)
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  try {
    const address = proxy.address()
    assert.ok(address && typeof address === 'object')
    const extraEnv = {
      TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port,
      OPTISENSUS_FILE_ASR_PROFILE: '',
    }
    env = await startApiHttpTestEnvironment({ batch: 'jm', label: '校速原单', models: true, extraEnv })
    const sim = env.modelsSimulator!
    const base = await segmentationBase(createTestFlowContext(env), sim, 'pace-original')
    seedAsr(base)
    for (const path of [analysis, transcription]) {
      const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
      const { version } = await applyReadyLibrary(base, id, path === analysis ? 82 : 83)
      const measure = () => calibrateTask(base, id, { expectedVersion: version })
      const start = calls.length
      intercept.drop = path
      assert.equal((await measure()).status, 502)
      assert.equal(intercept.drop, '')
      const retry = calls.length
      extraEnv.OPTISENSUS_FILE_ASR_PROFILE = profileKey
      await env.restart()
      base.ctx = createTestFlowContext(env)
      if (path === analysis) sim.setAuthorization(base.group.namespace, 'analysis-default', 'revoked', null)
      else
        sim.publish(base.group.namespace, profileKey, {
          parameters: { languageHints: { type: 'string', required: true } },
        })
      const recovered = calibrateOf(await measure())
      assert.equal(recovered.task.speed, path === analysis ? 4.55 : 3.09)
      assert.deepEqual(
        calls.slice(start).filter((c) => c === 'POST ' + analysis || c === 'POST ' + transcription),
        ['POST ' + path],
      )
      assert.ok(calls.slice(retry).includes('POST ' + path + '/lookup'))
      assert.ok(!calls.slice(retry).some((c) => c.endsWith('read-grants')))
    }
    await crashRecovery(base, env)
  } finally {
    await env?.stop()
    proxy.closeAllConnections()
    await proxy[Symbol.asyncDispose]()
  }
}
