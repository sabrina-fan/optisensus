import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { compactPrompt } from '../src/jm/prompt-budget.ts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { transcribe, transcriptionOf } from './support/jm-004-http-support.mts'
import { setupTranscriptionBase } from './support/jm-004-transcription-happy.mts'
import {
  apiContext,
  narrationBase,
  submitCurrent,
  tourBase,
} from './support/jm-010-generation-api-checks.mts'
import {
  currentTask,
  generationResponseOf,
  invocationSubmitBodies,
  overridePrompt,
} from './support/jm-010-generation-fixtures.mts'
import { previewOf, previewRemake, remakeGeneration } from './support/jm-011-recovery-fixtures.mts'
import { reviewedOf } from './support/jm-013-segment-review-core.mts'
import {
  gateSegment,
  reviewSegment,
  setReviewScenarios,
  resetReviewScenarios,
  setupSegmentBase,
  uploadSegment,
  wavBytes,
} from './support/jm-013-segment-review-fixtures.mts'
import { taskOf, updateTask } from './support/jm-http-flow.mts'
import {
  tourOutfits,
  uploadTourReferences,
  generateFirstTourSegment,
} from './support/jm-010-generation-jm008-tour-common.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: 'JM 逐字边界', models: true, media: true })
})
after(async () => {
  await env?.stop()
})

// transcription.py:19–25,42–48. The speech contract exposes options, not the decoder prompt.
test('JM-004 空词、混合分隔与600字边界按原顺序送达，越界不送单', async () => {
  const sim = env.modelsSimulator
  assert.ok(sim)
  for (const [index, [keywords, expected]] of (
    [
      [undefined, ''],
      [' ，;\r\n、； ', ''],
      [' 甲  乙;台灣、甲  乙\n“丙” ， 台灣；😀', '甲  乙，台灣，“丙”，😀'],
      ['词'.repeat(600), '词'.repeat(600)],
    ] as const
  ).entries()) {
    const base = await setupTranscriptionBase(apiContext(env), env.platform, sim, 'qa-hot-' + index)
    const start = sim.requests.length
    const orders = (): { body?: unknown }[] =>
      sim.requests.slice(start).filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions')
    const send = (value?: string) =>
      transcribe(base.ctx, base.group, base.project.id, base.task.id, {
        modelProfileKey: 'speech-primary',
        keywords: value,
      })
    if (index === 0) {
      for (const invalid of ['词'.repeat(601), Array.from({ length: 61 }, (_, i) => String(i)).join(',')]) {
        const response = await send(invalid)
        assert.equal((response.body as { code: string }).code, 'JM_TRANSCRIPTION_OPTIONS_INVALID')
        assert.equal(orders().length, 0)
      }
    }
    const posted = transcriptionOf(await send(keywords), 202)
    assert.equal(posted.keywords, expected)
    assert.equal(posted.transcribeModel, 'medium')
    assert.equal(orders().length, 1)
    const body = orders()[0]!.body as {
      model: { parameters: Record<string, unknown> }
      source: { readGrant: { sha256: string } }
    }
    assert.equal(body.source.readGrant.sha256, base.benchmark.sha256)
    assert.deepEqual(body.model.parameters, { language: 'zh', keywords: expected, transcribeModel: 'medium' })
  }
})

// prompt_budget.py:32–44 counts code points before the separate UTF-16 submission limit.
test('JM-006 万字和16码点去重边界保留引号、短句与镜头表', () => {
  const short = '😀'.repeat(14) + '。'
  const rule = '甲'.repeat(15) + '。'
  const shots = '全片约2个完整镜头' + rule + rule
  const prefix = short + short + rule
  const tail = '“甲。乙；”' + shots
  const padding = '丁'.repeat(10000 - Array.from(prefix + rule + tail).length)
  const exact = prefix + rule + tail + padding
  assert.equal(compactPrompt(exact), exact)
  assert.equal(compactPrompt(exact + '字'), prefix + tail + padding + '字')
})

test('JM-012 口播单段手改经预览、重做和同键重放，保留内部空白且只发一次重做', async () => {
  const base = await narrationBase(env, 'qa-word-remake')
  generationResponseOf(await submitCurrent(base, 1, 'qa-word-first'))
  const expected = '甲  乙\n“重复。”\\$&😀\n重复。'
  await overridePrompt(base, 1, '  甲  乙\r\n“重复。”\\$&😀\r\n重复。  ')
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.plan!.prompt, expected)
  assert.equal(invocationSubmitBodies(base).length, 1)
  const request = {
    segmentIndex: 1,
    expectedVersion: preview.taskVersion,
    previewSignature: preview.previewSignature,
    idempotencyKey: 'qa-word-redo',
  }
  const first = generationResponseOf(await remakeGeneration(base, request))
  assert.equal(first.attempt!.prompt, expected)
  const replay = generationResponseOf(await remakeGeneration(base, request))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, first.attempt!.attemptId)
  const sent = invocationSubmitBodies(base)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1]!.parameters, {
    prompt: expected,
    durationSec: 5,
    draft: false,
    omniReferenceTaskType: 'reference',
    watermark: false,
  })
  const { references } = (
    sent[1]!.input as { generation: { references: { role: string; sample: { digest: string } }[] } }
  ).generation
  assert.deepEqual(
    references.map((r) => [r.role, r.sample.digest]),
    [
      ['reference', base.task.media.person!.sha256],
      ['audio_reference', base.task.media.voice!.sha256],
    ],
  )
  assert.equal((await currentTask(base)).segments[0]!.prompt_override, expected)
})

test('JM-013 转写查询失败不发分析，重试同片后按顺序复核末字和静音', async (t) => {
  const sim = env.modelsSimulator
  assert.ok(sim)
  t.after(() => resetReviewScenarios(sim))
  const text = '今天看包装。今天看包装。'
  const base = await setupSegmentBase(apiContext(env), env.platform, sim, 'qa-review-repeat', {
    segments: [{ text }],
  })
  const bytes = wavBytes(180, 2.4)
  assert.equal((await uploadSegment(base, 0, bytes)).response.status, 201)
  const start = sim.requests.length
  const posts = () =>
    sim.requests.slice(start).filter((r) => r.method === 'POST' && r.path.startsWith('/v1/speech/'))
  setReviewScenarios(sim, text, { speechFailure: { status: 503, code: 'SPEECH_UNAVAILABLE' } })
  reviewedOf(await reviewSegment(base, 0), 'review')
  assert.equal((await gateSegment(base)).status, 409)
  assert.deepEqual(
    posts().map((r) => r.path),
    ['/v1/speech/transcriptions'],
  )
  setReviewScenarios(sim, text)
  reviewedOf(await reviewSegment(base, 0), 'passed')
  assert.equal((await gateSegment(base)).status, 200)
  const requests = posts()
  assert.deepEqual(
    requests.map((r) => r.path),
    ['/v1/speech/transcriptions', '/v1/speech/transcriptions/lookup', '/v1/speech/analyses'],
  )
  const digest = createHash('sha256').update(bytes).digest('hex')
  for (const [index, r] of requests.entries()) {
    const body = r.body as { model: unknown; source: { readGrant: { sha256: string } }; analysis?: unknown }
    assert.equal(body.source.readGrant.sha256, digest)
    if (index === 2) {
      assert.deepEqual(body.model, {
        purpose: 'speech.analyze',
        profileKey: 'speech-analysis-primary',
        parameters: {},
      })
      assert.deepEqual(body.analysis, { silence: { noiseDb: -40, minDurationMs: 1500 } })
    } else {
      assert.deepEqual(body.model, {
        purpose: 'speech.transcribe',
        profileKey: 'speech-primary',
        parameters: { language: 'zh', transcribeModel: 'medium', keywords: '' },
      })
    }
  }
})

// jm-007-original-factory 24s + tour.py:223–226. Text inserts location before product.
// The media sequence in tour.py:198–204 places product before location.
test('JM-007 双附件首段逐字验证场地、产品文案和实际媒体顺序', async () => {
  const base = await tourBase(env, 'qa-tour-both', { outfits: tourOutfits() })
  const refs = await uploadTourReferences(base)
  const task = await currentTask(base)
  const afternoon =
    createHash('sha256')
      .update(task.id + task.round_key)
      .digest()[3]! % 2
  const expected = afternoon
    ? '2b6f58618c35b5bd01b55a67d5fda823b0c7ae3b13941debbf4ea019c60879ce'
    : 'adc41361796ce9f3a09dd148d93ebc62f81fa440a16614c0b8afc950cdb71d7b'
  const attempt = await generateFirstTourSegment(base, refs.person)
  const sent = invocationSubmitBodies(base)
  assert.equal(sent.length, 1)
  const { prompt, ...fields } = sent[0]!.parameters as Record<string, unknown>
  assert.ok(typeof prompt === 'string')
  for (const value of [prompt, attempt.prompt])
    assert.equal(createHash('sha256').update(value).digest('hex'), expected)
  assert.deepEqual(fields, {
    draft: true,
    durationSec: 24,
    omniReferenceTaskType: 'reference',
    watermark: false,
  })
  const { generation } = sent[0]!.input as {
    generation: { references: { role: string; sample: { assetVersionId: string; digest: string } }[] }
  }
  assert.deepEqual(
    generation.references.map((r) => r.role),
    ['reference', 'audio_reference', 'reference', 'reference'],
  )
  assert.deepEqual(
    generation.references.slice(0, 2).map((r) => r.sample.digest),
    [refs.person.processed.sha256, task.media.voice!.sha256],
  )
  assert.notEqual(generation.references[0]!.sample.digest, task.media.person!.sha256)
  assert.equal(generation.references[0]!.sample.assetVersionId, refs.person.processed.platform_version_id)
  assert.equal(attempt.references[0]!.referenceRevision, refs.person.reference.revision)
  assert.deepEqual(
    generation.references.slice(2).map((r) => r.sample.assetVersionId),
    [refs.product.processed.platform_version_id, refs.location.processed.platform_version_id],
  )
})

// Independent fixed 8s fixture with core.py:12,138 defaults, beige-lounge seating
// and shooting.py:40–44 placement. Both daylight variants include the original punctuation.
test('JM-006 空场景和缺省服装回退会客室坐姿，首段预览与发单全文一致', async () => {
  const base = await narrationBase(env, 'qa-fallback', {
    segments: [
      { text: '欢迎。欢迎。', duration: 8 },
      { text: '好。', duration: 8 },
    ],
  })
  const { task, ctx, group, project } = base
  base.task = taskOf(
    await updateTask(ctx, group, project, task.id, {
      name: task.name,
      script: task.script,
      scene: '',
      budget: task.budget,
      speed: task.speed,
      expectedVersion: task.version,
    }),
    200,
  )
  const fresh = await currentTask(base)
  assert.equal(fresh.scene, '')
  const afternoon =
    createHash('sha256')
      .update(fresh.id + fresh.round_key)
      .digest()[3]! % 2
  const expected = afternoon
    ? '1fcdaed31fed7706f371db8f3f6212f52e243521c24575a168058a8e288dd4a5'
    : 'e2c7d2844bc3ffd288f35a4f5411a25ed0987b787f8883093eb703ae4cf8a4a5'
  const result = generationResponseOf(await submitCurrent(base, 1, 'qa-fallback-first'))
  const sent = invocationSubmitBodies(base)
  assert.equal(sent.length, 1)
  const params = sent[0]!.parameters as Record<string, unknown>
  assert.equal(params.durationSec, 8)
  for (const value of [fresh.segments[0]!.prompt, result.attempt!.prompt, params.prompt]) {
    assert.ok(typeof value === 'string')
    assert.equal(createHash('sha256').update(value).digest('hex'), expected)
  }
})
