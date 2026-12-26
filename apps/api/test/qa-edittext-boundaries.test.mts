import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseGeneratePatchBody } from '../src/edit-revision/input.ts'
import { buildTimestampedDraft } from '../src/script-pairing/draft.ts'

test('CY-007 缺省不选批注，4000 边界与空白拒绝', () => {
  const parse = (prompt: string) =>
    parseGeneratePatchBody({
      prompt,
      templateId: 'template',
      templateVersion: 1,
      profileKey: 'recipe-patch-default',
      expectedRevision: 1,
      expectedFlowVersion: 1,
      idempotencyKey: 'fixed',
    })
  const accepted = parse('甲'.repeat(4000))
  assert.deepEqual(accepted.annotationIds, [])
  assert.deepEqual(accepted.parameters, {})
  assert.equal(accepted.replacementAsset, null)
  assert.equal(accepted.prompt, '甲'.repeat(4000))
  for (const prompt of ['', ' \n ', '甲'.repeat(4001)])
    assert.throws(() => parse(prompt), { code: 'EDIT_REVISION_INVALID_INPUT' })
})

function repeatedSpeech() {
  const sentence = {
    text: '公園。',
    simplifiedText: '公园。',
    normalizedText: '公园',
    timingGap: false,
    timingReason: null,
  }
  const word = {
    index: 0,
    text: '園',
    simplifiedText: '园',
    normalizedText: '园',
    punctuation: '。',
    simplifiedPunctuation: '。',
    confidence: 0.9,
  }
  return buildTimestampedDraft({
    schemaVersion: '1.0',
    text: '公園。公園。',
    simplifiedText: '公园。公园。',
    normalizedText: '公园公园',
    sentenceCount: 2,
    wordCount: 2,
    gapCount: 1,
    repeatedLinesPreserved: true,
    timingGaps: [{ sentenceIndex: 1, wordIndex: 0, text: '園', reason: 'missing_word_timing' }],
    sentences: [
      {
        ...sentence,
        index: 0,
        beginMs: 0,
        endMs: 1000,
        words: [{ ...word, beginMs: 600, endMs: 1000, timingGap: false, timingReason: null }],
      },
      {
        ...sentence,
        index: 1,
        beginMs: 3000,
        endMs: 4000,
        words: [
          { ...word, beginMs: null, endMs: null, timingGap: true, timingReason: 'missing_word_timing' },
        ],
      },
    ],
  })
}

test('CY-004 固定回执保留重复句、两秒静音间隔和末字，缺时间的词交人工复核', () => {
  const draft = repeatedSpeech()
  assert.deepEqual(
    draft.sentences.map((s) => [s.text, s.simplifiedText, s.beginMs, s.endMs, s.reviewRequired]),
    [
      ['公園。', '公园。', 0, 1000, false],
      ['公園。', '公园。', 3000, 4000, true],
    ],
  )
  assert.equal(draft.repeatedLinesPreserved, true)
  assert.deepEqual(draft.reviewReasons, ['missing_word_timing'])
  const last = draft.sentences.at(-1)!.words[0]!
  assert.deepEqual(
    [last.text, last.simplifiedText, last.punctuation, last.endMs, last.reviewRequired],
    ['園', '园', '。', null, true],
  )
})
