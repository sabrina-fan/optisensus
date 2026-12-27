import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { putPart, sha256Hex } from './support/assets-http-flow.mts'
import { assertJmError, jmSend } from './support/jm-http-flow.mts'
import {
  benchmarkPath,
  startBenchmarkUpload,
  transcriptionPath,
  readTranscription,
  transcribe,
  transcriptionOf,
  uploadBenchmark,
} from './support/jm-004-http-support.mts'
import {
  setupTranscriptionBase,
  TRANSCRIBE_BODY,
  type TranscriptionBase,
} from './support/jm-004-transcription-happy.mts'
import {
  setTenSecondScenario,
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'

let harness: JmConcurrencyHarness

before(async () => {
  harness = await startJmConcurrencyHarness('JM-004 回执恢复')
})
after(async () => {
  await harness?.env.stop()
})

function submit(base: TranscriptionBase) {
  return transcribe(base.ctx, base.group, base.project.id, base.task.id, TRANSCRIBE_BODY)
}

async function refresh(base: TranscriptionBase) {
  return (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
}

function orders(base: TranscriptionBase) {
  return base.simulator.requests
    .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
    .map(
      (entry) =>
        entry.body as {
          idempotencyKey: string
          model: unknown
          source: { readGrant: { objectVersion: string; url: string } }
        },
    )
}

async function loseReceipt(base: TranscriptionBase) {
  base.simulator.setSpeechExtra({ transcriptionId: null })
  try {
    assert.equal((await submit(base)).status, 502)
  } finally {
    base.simulator.setSpeechExtra(undefined)
  }
}

function assertSameOrder(base: TranscriptionBase) {
  const sent = orders(base)
  assert.ok(sent.length >= 2)
  assert.equal(new Set(sent.map((order) => order.idempotencyKey)).size, 1)
  assert.notEqual(sent.at(-1)?.source.readGrant.url, sent[0]?.source.readGrant.url)
  assert.deepEqual(sent.at(-1)?.model, sent[0]?.model)
  assert.equal(sent.at(-1)?.source.readGrant.objectVersion, sent[0]?.source.readGrant.objectVersion)
  const original = sent[0]
  assert.ok(original)
  assert.deepEqual(original.model, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-primary',
    parameters: { language: 'zh', transcribeModel: 'small', keywords: '合成词，地名' },
  })
  return original
}

test('受理后回执缺单号，刷新与并发重试找回原单，主动重新识别和换片各开新单', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-lost')
  setTenSecondScenario(sim, 'transcribing', ['succeeded', 'succeeded'])
  await loseReceipt(base)
  const [first, ...retries] = await Promise.all([refresh(base), submit(base), submit(base)])
  assert.equal(first?.transcriptionId, 'spc_sim_1')
  assert.ok(retries.every((response) => response.status === 202 || response.status === 409))
  const original = assertSameOrder(base)
  await refresh(base)
  assert.equal((await refresh(base))?.status, 'succeeded')
  assert.equal(transcriptionOf(await submit(base), 202).transcriptionId, 'spc_sim_2')
  await refresh(base)
  assert.equal((await refresh(base))?.status, 'succeeded')
  await uploadBenchmark(
    base.ctx,
    base.group,
    base.project.id,
    base.task.id,
    Buffer.from('new synthetic clip'),
  )
  assert.equal(transcriptionOf(await submit(base), 202).transcriptionId, 'spc_sim_3')
  assert.notEqual(
    orders(base).at(-1)?.source.readGrant.objectVersion,
    original.source.readGrant.objectVersion,
  )
})

test('转写前已上传的替换片不能在原单待恢复时完成登记', async () => {
  const base = await setupTranscriptionBase(
    harness.context(),
    harness.env.platform,
    harness.simulator(),
    'jm-pending',
  )
  setTenSecondScenario(base.simulator, 'transcribing', ['succeeded', 'succeeded'])
  const { ctx, group, project, task } = base
  const bytes = Buffer.from('clip B')
  const upload = await startBenchmarkUpload(ctx, group, project.id, task.id, {
    fileName: 'B.mp4',
    contentType: 'video/mp4',
    byteSize: bytes.length,
  })
  assert.ok(upload.uploadGrant)
  assert.equal((await putPart(upload.uploadGrant.url, 1, bytes, upload.contentType)).status, 200)
  await loseReceipt(base)
  const complete = () =>
    jmSend(
      ctx,
      group,
      'POST',
      benchmarkPath(group, project.id, task.id) + '/uploads/' + upload.uploadId + '/complete',
      { sha256: sha256Hex(bytes) },
    )
  assertJmError(await complete(), group, 409, 'JM_TRANSCRIPTION_ACTIVE')
  const recovered = await readTranscription(ctx, group, project.id, task.id)
  assert.equal(recovered.benchmark?.sha256, base.benchmark.sha256)
  assert.equal(recovered.transcription?.status, 'transcribing')
  await refresh(base)
  assert.equal((await refresh(base))?.status, 'succeeded')
  assert.equal((await complete()).status, 201)
  assert.equal((await complete()).status, 200)
  assert.equal(await refresh(base), null)
  const restarted = transcriptionOf(await submit(base), 202)
  assert.equal(restarted.originalText, null)
  assert.deepEqual(restarted.segments, [])
  assert.equal(restarted.backups.length, 1)
})

test('原单无回执时拒绝更换语言，换签重试被拒后刷新仍按原键恢复', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-regrant')
  const before = orders(base).length
  await loseReceipt(base)
  const changed = await transcribe(base.ctx, base.group, base.project.id, base.task.id, {
    ...TRANSCRIBE_BODY,
    modelParameters: { language: 'en' },
  })
  assertJmError(changed, base.group, 409, 'JM_TRANSCRIPTION_ACTIVE')
  assert.equal(orders(base).length, before + 1)
  sim.failNextSpeech(403, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal((await submit(base)).status, 403)
  assert.equal((await refresh(base))?.status, 'transcribing')
  const sent = orders(base)
  assert.equal(sent.at(-1)?.idempotencyKey, sent[before]?.idempotencyKey)
})

test('仅发布 language 的语音档案拒绝无法送达的识别模式与热词，不静默丢弃', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-language')
  const profileKey = 'speech-language'
  sim.seedProfile(base.group.namespace, {
    purpose: 'speech.transcribe',
    profileKey,
    displayName: '合成中文转写',
    modelId: 'synthetic-language',
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.transcribe'],
    parameters: { language: { type: 'string', required: false, default: 'zh', minLength: 2, maxLength: 16 } },
  })
  const before = orders(base).length
  const unsupportedKeywords = await transcribe(base.ctx, base.group, base.project.id, base.task.id, {
    modelProfileKey: profileKey,
    keywords: '合成词, 地名；合成词',
  })
  assertJmError(unsupportedKeywords, base.group, 400, 'JM_MODEL_PARAMETERS_INVALID')
  const unsupportedMode = await transcribe(base.ctx, base.group, base.project.id, base.task.id, {
    modelProfileKey: profileKey,
    transcribeModel: 'small',
    keywords: '',
  })
  assertJmError(unsupportedMode, base.group, 400, 'JM_MODEL_PARAMETERS_INVALID')
  assert.equal(orders(base).length, before)
  const posted = transcriptionOf(
    await transcribe(base.ctx, base.group, base.project.id, base.task.id, {
      modelProfileKey: profileKey,
      transcribeModel: 'medium',
      keywords: '',
    }),
    202,
  )
  assert.equal(posted.keywords, '')
  assert.equal(posted.transcribeModel, 'medium')
  assert.deepEqual(orders(base).at(-1)?.model, {
    purpose: 'speech.transcribe',
    profileKey,
    parameters: { language: 'zh' },
  })
})

test('已受理单暂时查不到时保留单号，阻止另开新单', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-lookup')
  setTenSecondScenario(sim, 'transcribing', ['succeeded', 'succeeded'])
  const posted = transcriptionOf(await submit(base), 202)
  const before = orders(base).length
  sim.failNextSpeech(404, 'SPEECH_NOT_FOUND')
  const path = transcriptionPath(base.group, base.project.id, base.task.id)
  const failed = await jmSend(base.ctx, base.group, 'GET', path)
  assert.equal(failed.status, 404)
  assertJmError(await submit(base), base.group, 409, 'JM_TRANSCRIPTION_ACTIVE')
  assert.equal((await refresh(base))?.transcriptionId, posted.transcriptionId)
  assert.equal((await refresh(base))?.status, 'succeeded')
  assert.equal(orders(base).length, before)
})

test('受理回执的片源与登记不符时保留原键，查询串单不得覆盖原单号', async () => {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, 'jm-receipt')
  setTenSecondScenario(sim, 'transcribing', ['succeeded', 'succeeded'])
  sim.setSpeechExtra({ source: { objectVersion: 'other-version', sha256: '0'.repeat(64), byteSize: 10 } })
  try {
    assert.equal((await submit(base)).status, 502)
  } finally {
    sim.setSpeechExtra(undefined)
  }
  const key = orders(base).at(-1)?.idempotencyKey
  const accepted = await refresh(base)
  assert.ok(accepted?.transcriptionId)
  assert.equal(orders(base).at(-1)?.idempotencyKey, key)
  sim.setSpeechExtra({ transcriptionId: 'spc_sim_other' })
  try {
    const path = transcriptionPath(base.group, base.project.id, base.task.id)
    assert.equal((await jmSend(base.ctx, base.group, 'GET', path)).status, 502)
  } finally {
    sim.setSpeechExtra(undefined)
  }
  assert.equal((await refresh(base))?.transcriptionId, accepted.transcriptionId)
  assert.equal((await refresh(base))?.status, 'succeeded')
})
