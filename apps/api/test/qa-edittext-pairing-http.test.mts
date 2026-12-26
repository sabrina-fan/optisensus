import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addVideo,
  addScript,
  boardNow,
  boardOf,
  pairingRequest,
  startScriptPairingHarness,
  transcribeBody,
  videoOf,
  assertPairingError,
} from './support/script-pairing-harness.mts'

test(
  'CY-004 已配稿按原声提取时间，重复提交、刷新失败与重开都保留稿件和校订',
  { timeout: 90000 },
  async (t) => {
    const h = await startScriptPairingHarness()
    t.after(() => h.close())
    const target = await h.newTarget('paired-timing')
    const name = 'timing.mp4'
    await addVideo(h, target, name, 79)
    await addScript(h, target, 'timing.md', '保留配对稿')
    const video = videoOf(await boardNow(h, target), name)
    const pairedScriptId = video.pairing.scriptId
    assert.ok(pairedScriptId)
    const post = (suffix: string, body?: unknown) =>
      pairingRequest(h, target, '/videos/' + video.videoId + '/' + suffix, { method: 'POST', body })
    await post('manuscript', { text: '保留手工稿' })
    const submit = () => post('transcriptions', { ...transcribeBody(), pairedScriptId })
    const submits = () =>
      h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions')
    assert.equal(submits().length, 0)
    const started = videoOf(boardOf(await submit(), 202), name)
    assert.ok(started.draft?.transcriptionId)
    assert.equal(
      videoOf(boardOf(await submit(), 202), name).draft?.transcriptionId,
      started.draft.transcriptionId,
    )
    const ready = videoOf(boardOf(await post('draft/refresh')), name)
    assert.ok(ready.draft?.original)
    assert.equal(ready.draft.original.sentences.length, 2)
    const sentences = [
      { index: 0, text: '校订甲' },
      { index: 1, text: '校订乙' },
    ]
    boardOf(await post('draft/corrections', { sentences }))
    h.simulator.failNext(503, 'MODEL_UNAVAILABLE')
    assert.equal((await post('draft/refresh')).status, 503)
    assert.equal((await submit()).status, 202)
    boardOf(await post('draft/refresh'))
    const saved = await boardNow(h, target)
    const reopened = videoOf(saved, name)
    assert.equal(reopened.pairing.scriptId, pairedScriptId)
    assert.equal(saved.scripts[0]?.content, '保留配对稿')
    assert.equal(reopened.manuscript, '保留手工稿')
    assert.deepEqual(reopened.draft?.original, ready.draft.original)
    assert.deepEqual(reopened.draft?.corrected?.sentences, sentences)
    assert.equal(submits().length, 1)
    assert.doesNotMatch(JSON.stringify(submits()[0]!.body), /保留配对稿|保留手工稿|校订甲/u)
    await addScript(h, target, 'timing.txt', '第二稿')
    assertPairingError(await submit(), 409, 'SCRIPT_PAIRING_CHOICE_AMBIGUOUS')
    assert.equal(submits().length, 1)
  },
)

test('CY-004 手选稿校验选择，首次查单中断后复用原单，不向新配置套用旧时间', { timeout: 90000 }, async (t) => {
  const h = await startScriptPairingHarness()
  t.after(() => h.close())
  const target = await h.newTarget('manual-timing')
  const name = 'talk.mp4'
  await addVideo(h, target, name, 82)
  await addScript(h, target, 'manual.txt', '手选稿')
  const initial = await boardNow(h, target)
  const video = videoOf(initial, name)
  const pairedScriptId = initial.scripts[0]!.scriptId
  const post = (suffix: string, body?: unknown) =>
    pairingRequest(h, target, '/videos/' + video.videoId + '/' + suffix, { method: 'POST', body })
  const submit = () => post('transcriptions', { ...transcribeBody(), pairedScriptId })
  const count = () =>
    h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions').length
  assertPairingError(await submit(), 404, 'SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE')
  assert.equal(count(), 0)
  boardOf(await post('choice', { choice: 'script', scriptId: pairedScriptId }))
  const started = videoOf(boardOf(await submit(), 202), name)
  h.simulator.failNext(503, 'MODEL_UNAVAILABLE')
  assert.equal((await post('draft/refresh')).status, 503)
  const resumed = videoOf(boardOf(await submit(), 202), name)
  assert.equal(resumed.draft?.transcriptionId, started.draft?.transcriptionId)
  assert.equal(count(), 1)
  const result = videoOf(boardOf(await post('draft/refresh')), name)
  assert.equal(result.draft?.status, 'ready')
  assert.equal(result.pairing.status, 'selected')
  assertPairingError(
    await post('transcriptions', {
      ...transcribeBody('speech-synth-basic', { language: 'en' }),
      pairedScriptId,
    }),
    409,
    'SCRIPT_PAIRING_DRAFT_CONFLICT',
  )
  assert.equal(count(), 1)
})

test('CY-004 同一手稿并发点击只发一次请求，回读同一原声时间', { timeout: 90000 }, async (t) => {
  const h = await startScriptPairingHarness()
  t.after(() => h.close())
  const target = await h.newTarget('timing-repeat')
  const name = 'repeat.mp4'
  await addVideo(h, target, name, 95)
  const video = videoOf(await boardNow(h, target), name)
  const path = '/videos/' + video.videoId
  await pairingRequest(h, target, path + '/manuscript', { method: 'POST', body: { text: '独立手稿' } })
  const send = () =>
    pairingRequest(h, target, path + '/transcriptions', { method: 'POST', body: transcribeBody() })
  const responses = await Promise.all([send(), send()])
  const submits = h.simulator.requests.filter(
    (r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions',
  )
  assert.equal(submits.length, 1)
  const ids = responses.map((response) => videoOf(boardOf(response, 202), name).draft?.transcriptionId)
  assert.ok(ids[0])
  assert.equal(ids[0], ids[1])
})
