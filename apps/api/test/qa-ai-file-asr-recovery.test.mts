import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { getTask, taskOf } from './support/jm-http-flow.mts'
import { repeatedTenSecondTimeline, tenSecondDurationPts } from './support/jm-004-transcription-fixtures.mts'
import { readTranscription, transcribe, transcriptionOf } from './support/jm-004-http-support.mts'
import {
  correctedTask,
  setupTranscriptionBase,
  TRANSCRIBE_BODY,
} from './support/jm-004-transcription-happy.mts'
import { apiContext } from './support/jm-010-generation-api-checks.mts'
import { isRecord } from './support/mp-005-simulator-shared.mts'

async function startRecognition(t: TestContext, label: string, scenario: string) {
  const env = await startApiHttpTestEnvironment({ batch: 'jm', label, models: true })
  t.after(() => env.stop())
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  const base = await setupTranscriptionBase(apiContext(env), env.platform, simulator, scenario)
  const args = [base.ctx, base.group, base.project.id, base.task.id] as const
  const read = async () => (await readTranscription(...args)).transcription
  const task = async () => taskOf(await getTask(...args), 200)
  const start = simulator.requests.length
  const orders = () =>
    simulator.requests
      .slice(start)
      .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
  const run = async (
    outcome: 'success' | 'empty' | 'failed',
    timeline = repeatedTenSecondTimeline(),
    durationPts = tenSecondDurationPts,
  ) => {
    simulator.setSpeechScenario({
      submitStatus: 'transcribing',
      durationPts,
      steps: [outcome === 'failed' ? 'failed' : 'succeeded'],
      timeline:
        outcome === 'empty'
          ? {
              ...timeline,
              text: '',
              simplifiedText: '',
              normalizedText: '',
              sentences: [],
              sentenceCount: 0,
              wordCount: 0,
            }
          : timeline,
      ...(outcome === 'failed' ? { error: { code: 'AUDIO_DECODE_FAILED', retryable: false } } : {}),
    })
    transcriptionOf(await transcribe(...args, TRANSCRIBE_BODY), 202)
    const state = await read()
    return state?.status === 'saving' ? read() : state
  }
  return { base, run, read, task, orders }
}

test('JM-004 校订后重识别失败和空回执保留原稿，成功重试仅备份一次', async (t) => {
  const { base, run, read, task, orders } = await startRecognition(t, 'QA-AI 重识别', 'qa-reopen')
  const original = await run('success')
  assert.equal(original?.status, 'succeeded')
  assert.equal(original.originalText, '今天天气很好，我们一起去公园散步。'.repeat(2))
  assert.deepEqual(
    original.segments.map((segment) => [segment.beginMs, segment.endMs]),
    [
      [0, 4280],
      [5760, 9720],
    ],
  )
  const corrected = await correctedTask(base, '用户校订：保留末字。')
  for (const [outcome, code] of [
    ['failed', 'AUDIO_DECODE_FAILED'],
    ['empty', 'JM_TRANSCRIPTION_EMPTY'],
  ] as const) {
    const failed = await run(outcome)
    assert.equal(failed?.status, 'failed')
    assert.equal(failed.error?.code, code)
    const reopened = await read()
    assert.equal(reopened?.originalText, original.originalText)
    assert.deepEqual(reopened?.backups, original.backups)
    const current = await task()
    assert.equal(current.version, corrected.version)
    assert.equal(current.script, corrected.script)
  }
  const retry = await run('success')
  assert.equal(retry?.status, 'succeeded')
  assert.equal((await task()).script, original.originalText)
  assert.deepEqual(
    (await read())?.backups.map((entry) => entry.text),
    ['旧校订稿', corrected.script],
  )
  const submitted = orders()
  assert.equal(submitted.length, 4)
  const keys = submitted.map(({ body }) => {
    if (!isRecord(body) || typeof body.idempotencyKey !== 'string') throw new TypeError('转写订单缺少幂等键')
    return body.idempotencyKey
  })
  assert.equal(new Set(keys).size, 4)
})

function singleSentence(text: string, endMs: number) {
  const timeline = repeatedTenSecondTimeline()
  const first = timeline.sentences[0]!
  const content = { text, simplifiedText: text, normalizedText: text }
  const word = { ...first.words[0]!, ...content, endMs }
  const sentence = { ...first, ...content, endMs, words: [word] }
  return { ...timeline, ...content, sentences: [sentence], sentenceCount: 1, wordCount: 1 }
}

test('JM-004 原版质量门槛阻止乱码、异常标点和长段漏词覆盖校订稿', async (t) => {
  const { base, run, task, read } = await startRecognition(t, 'QA-AI 质量保护', 'qa-quality')
  const previous = await run('success')
  assert.equal(previous?.status, 'succeeded')
  const corrected = await correctedTask(base, '校订稿末字。')
  for (const [text, endMs] of [
    ['识别�末字', 2000],
    ['一﹔二﹕三﹔', 2000],
    ['只有末字', 12000],
  ] as const) {
    const state = await run('success', singleSentence(text, endMs), 192000)
    assert.equal(state?.status, 'failed', text)
    assert.equal(state.error?.code, 'JM_TRANSCRIPTION_QUALITY')
    const current = await task()
    assert.equal(current.script, corrected.script)
    assert.equal(current.version, corrected.version)
    const reopened = await read()
    assert.deepEqual(reopened?.backups, previous.backups)
    assert.equal(reopened?.originalText, previous.originalText)
  }
  const valid = await run('success', singleSentence('一二三四五六七八九十末字', 12000), 192000)
  assert.equal(valid?.status, 'succeeded')
})
