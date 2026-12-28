import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  normalizeStem,
  resolvePairing,
  unmatchedScripts,
  validateScriptFileName,
  validateVideoFileName,
} from '../src/script-pairing/matching.ts'
import {
  parseAddScriptBody,
  parseAddVideoBody,
  parseChoiceBody,
  parseCorrectionsBody,
  parseManuscriptBody,
  parseRenameScriptBody,
  parseTranscribeBody,
} from '../src/script-pairing/policy.ts'
import type { SpeechTranscriptionView } from '../src/mp-006-views.ts'
import { buildTimestampedDraft } from '../src/script-pairing/draft.ts'
import type { ScriptPairingChoice, ScriptPairingVideoRecord } from '../src/script-pairing/types.ts'

function video(id: string, stem: string, extra: Partial<ScriptPairingVideoRecord> = {}) {
  return {
    id,
    stem,
    choice: 'auto' as ScriptPairingChoice,
    scriptId: null,
    ...extra,
  }
}

test('文件名规范化按 NFKC、去首尾空白和小写，并只去最后一段扩展名', () => {
  assert.equal(normalizeStem('  Garden.MP4 '), 'garden')
  assert.equal(normalizeStem('ＧＡＲＤＥＮ．ｍｐ４'), 'garden')
  assert.equal(normalizeStem('Talk.v2.FINAL.md'), 'talk.v2.final')
  assert.equal(normalizeStem('noext'), 'noext')
  assert.equal(normalizeStem('a.b.txt'), 'a.b')
})

test('原片仅接受 mp4、mov、mkv、m4v、webm，文案仅接受 txt 或 md', () => {
  for (const name of ['garden.mp4', 'A.MOV', 'source.mkv', 'clip.m4v', 'reel.webm']) {
    const checked = validateVideoFileName(name)
    assert.equal(checked.ok, true, name)
  }
  for (const name of ['garden.txt', 'notes.MD']) {
    const checked = validateScriptFileName(name)
    assert.equal(checked.ok, true, name)
    if (checked.ok) assert.match(checked.value.format, /^(txt|md)$/u)
  }
  assert.deepEqual(validateVideoFileName('clip.avi'), { ok: false, reason: 'unsupported' })
  assert.deepEqual(validateScriptFileName('notes.pdf'), { ok: false, reason: 'unsupported' })
  assert.deepEqual(validateVideoFileName('.mp4'), { ok: false, reason: 'invalid' })
  assert.deepEqual(validateVideoFileName('dir/clip.mp4'), { ok: false, reason: 'invalid' })
  assert.deepEqual(validateScriptFileName('  '), { ok: false, reason: 'invalid' })
  const trimmed = validateScriptFileName('  notes.TXT  ')
  assert.equal(trimmed.ok, true)
  if (trimmed.ok) assert.deepEqual(trimmed.value, { fileName: 'notes.TXT', stem: 'notes', format: 'txt' })
})

test('唯一同名文案自动配对，无同名文案标记缺稿', () => {
  const scripts = [{ id: 'doc-a', stem: 'garden' }]
  const videos = [video('v1', 'garden'), video('v2', 'silent')]
  const matched = resolvePairing(videos[0]!, scripts, videos)
  assert.deepEqual(matched, {
    status: 'auto_matched',
    scriptId: 'doc-a',
    reason: 'unique_match',
    candidates: [{ id: 'doc-a', stem: 'garden' }],
  })
  const missing = resolvePairing(videos[1]!, scripts, videos)
  assert.deepEqual(missing, {
    status: 'missing',
    scriptId: null,
    reason: 'no_same_stem_script',
    candidates: [],
  })
})

test('同名 TXT 与 MD 并存保持待选，不静默选择任一文案', () => {
  const scripts = [
    { id: 'doc-txt', stem: 'garden' },
    { id: 'doc-md', stem: 'garden' },
    { id: 'doc-other', stem: 'other' },
  ]
  const videos = [video('v1', 'garden')]
  const resolved = resolvePairing(videos[0]!, scripts, videos)
  assert.equal(resolved.status, 'ambiguous')
  assert.equal(resolved.scriptId, null)
  assert.equal(resolved.reason, 'multiple_scripts')
  assert.deepEqual(
    resolved.candidates.map((item) => item.id),
    ['doc-txt', 'doc-md'],
  )
})

test('同名多份原片逐份等待选择，显式选择不静默覆盖', () => {
  const scripts = [{ id: 'doc-a', stem: 'dup' }]
  const videos = [video('v1', 'dup'), video('v2', 'dup')]
  const waiting = resolvePairing(videos[0]!, scripts, videos)
  assert.equal(waiting.status, 'ambiguous')
  assert.equal(waiting.reason, 'multiple_videos')
  assert.equal(waiting.scriptId, null)

  videos[0]!.choice = 'script'
  videos[0]!.scriptId = 'doc-a'
  const selected = resolvePairing(videos[0]!, scripts, videos)
  assert.equal(selected.status, 'selected')
  assert.equal(selected.scriptId, 'doc-a')
  assert.equal(selected.reason, 'selected_script')
  assert.equal(resolvePairing(videos[1]!, scripts, videos).status, 'ambiguous')

  videos[1]!.choice = 'none'
  const skipped = resolvePairing(videos[1]!, scripts, videos)
  assert.equal(skipped.status, 'none')
  assert.equal(skipped.scriptId, null)
  assert.equal(skipped.reason, 'manual_none')
  assert.deepEqual(
    skipped.candidates.map((item) => item.id),
    ['doc-a'],
  )
})

test('未配对文案排除已被自动配对或显式选择的文案', () => {
  const scripts = [
    { id: 'doc-1', stem: 'garden' },
    { id: 'doc-2', stem: 'garden' },
    { id: 'doc-3', stem: 'other' },
  ]
  const videos = [video('v1', 'garden', { choice: 'script', scriptId: 'doc-2' }), video('v2', 'alone')]
  const unmatched = unmatchedScripts(videos, scripts)
  assert.deepEqual(
    unmatched.map((item) => item.id),
    ['doc-1', 'doc-3'],
  )
})

test('文案选择与手稿请求体严格校验并拒绝未知字段', () => {
  assert.deepEqual(parseChoiceBody({ choice: 'auto' }), { ok: true, value: { choice: 'auto' } })
  assert.deepEqual(parseChoiceBody({ choice: 'none' }), { ok: true, value: { choice: 'none' } })
  assert.deepEqual(parseChoiceBody({ choice: 'script', scriptId: 'pdoc_1' }), {
    ok: true,
    value: { choice: 'script', scriptId: 'pdoc_1' },
  })
  assert.equal(parseChoiceBody({ choice: 'script' }).ok, false)
  assert.equal(parseChoiceBody({ choice: 'auto', scriptId: 'pdoc_1' }).ok, false)
  assert.equal(parseChoiceBody({ choice: 'auto', extra: 1 }).ok, false)

  assert.deepEqual(parseManuscriptBody({ text: '手稿\n第二行' }), {
    ok: true,
    value: { text: '手稿\n第二行' },
  })
  assert.equal(parseManuscriptBody({ text: 'x'.repeat(20_001) }).ok, false)
  assert.equal(parseManuscriptBody({ text: 'ok', extra: true }).ok, false)
})

test('转写与校订请求体严格校验并拒绝未知字段', () => {
  const model = {
    purpose: 'speech.transcribe',
    profileKey: 'synthetic-speech',
    parameters: { punctuation: true, language: 'zh' },
  }
  assert.deepEqual(parseTranscribeBody({ model }), { ok: true, value: { model } })
  assert.equal(parseTranscribeBody({ model: { ...model, purpose: 'text.generate' } }).ok, false)
  assert.equal(parseTranscribeBody({ model: { ...model, provider: 'x' } }).ok, false)
  assert.equal(parseTranscribeBody({ model, extra: 1 }).ok, false)
  assert.equal(parseTranscribeBody({ model: { ...model, parameters: { bad: undefined } } }).ok, false)
  assert.equal(parseTranscribeBody({ model: { ...model, profileKey: 'bad profile' } }).ok, false)

  const corrections = {
    sentences: [
      { index: 0, text: '校订第一句' },
      { index: 1, text: '校订第二句' },
    ],
  }
  assert.deepEqual(parseCorrectionsBody(corrections, 2), {
    ok: true,
    value: { sentences: corrections.sentences },
  })
  assert.equal(parseCorrectionsBody(corrections, 3).ok, false)
  assert.equal(
    parseCorrectionsBody(
      {
        sentences: [
          { index: 0, text: ' ' },
          { index: 1, text: 'a' },
        ],
      },
      2,
    ).ok,
    false,
  )
  assert.equal(
    parseCorrectionsBody(
      {
        sentences: [
          { index: 0, text: 'a' },
          { index: 0, text: 'b' },
        ],
      },
      2,
    ).ok,
    false,
  )
  assert.equal(parseCorrectionsBody({ sentences: [{ index: 0, text: 'a', extra: 1 }] }, 1).ok, false)
})

test('新增原片与文案请求体校验', () => {
  assert.equal(parseAddVideoBody({ assetId: 'asset-1', versionId: 'av-1', fileName: 'a.mp4' }).ok, true)
  assert.equal(
    parseAddVideoBody({ assetId: 'asset-1', versionId: 'av-1', fileName: 'a.mp4', x: 1 }).ok,
    false,
  )
  assert.equal(parseAddVideoBody({ assetId: '', versionId: 'av-1', fileName: 'a.mp4' }).ok, false)
  assert.equal(parseAddScriptBody({ fileName: 'a.txt', content: '# 稿' }).ok, true)
  assert.equal(parseAddScriptBody({ fileName: 'a.txt', content: 1 }).ok, false)
  assert.equal(parseAddScriptBody({ fileName: 'a.txt', content: 'x'.repeat(20_001) }).ok, false)
  assert.equal(parseRenameScriptBody({ fileName: 'b.md' }).ok, true)
  assert.equal(parseRenameScriptBody({ fileName: 'b.md', content: 'x' }).ok, false)
})

test('转写底稿保留句词时间并为缺失词级证据标明待核', () => {
  const draft = buildTimestampedDraft(syntheticTimeline())
  assert.equal(draft.schemaVersion, '1.0')
  assert.equal(draft.text, '今天天氣很好，\n今天天氣很好，')
  assert.equal(draft.gapCount, 1)
  assert.equal(draft.repeatedLinesPreserved, true)
  assert.deepEqual(
    draft.sentences.map((sentence) => [sentence.beginMs, sentence.endMs]),
    [
      [0, 2400],
      [6000, 8400],
    ],
  )
  const first = draft.sentences[0]!
  assert.equal(first.reviewRequired, false)
  assert.deepEqual(first.reviewReasons, [])
  assert.equal(first.words[0]!.reviewRequired, false)
  assert.equal(first.words[0]!.confidence, 0.99)

  const second = draft.sentences[1]!
  assert.equal(second.reviewRequired, true)
  assert.ok(second.reviewReasons.includes('missing_word_timing'))
  assert.ok(second.reviewReasons.includes('missing_confidence'))
  const missing = second.words[1]!
  assert.equal(missing.text, '天氣')
  assert.equal(missing.beginMs, null)
  assert.equal(missing.endMs, null)
  assert.equal(missing.timingGap, true)
  assert.equal(missing.timingReason, 'missing_word_timing')
  assert.equal(missing.confidence, null)
  assert.equal(missing.reviewRequired, true)
  assert.deepEqual(missing.reviewReasons, ['missing_word_timing', 'missing_confidence'])
  assert.equal(second.words[0]!.reviewRequired, false)
  assert.equal(second.words[2]!.reviewRequired, false)
  assert.equal(draft.reviewRequired, true)
  assert.ok(draft.reviewReasons.includes('missing_word_timing'))
  assert.ok(draft.reviewReasons.includes('missing_confidence'))
})

test('完整词级证据不标待核，缺词或低置信度证据标待核', () => {
  const good = buildTimestampedDraft({
    schemaVersion: '1.0',
    text: '好',
    simplifiedText: '好',
    normalizedText: '好',
    sentences: [
      {
        index: 0,
        text: '好',
        simplifiedText: '好',
        normalizedText: '好',
        beginMs: 0,
        endMs: 500,
        timingGap: false,
        timingReason: null,
        words: [
          {
            index: 0,
            text: '好',
            punctuation: '',
            simplifiedText: '好',
            simplifiedPunctuation: '',
            normalizedText: '好',
            beginMs: 0,
            endMs: 500,
            timingGap: false,
            timingReason: null,
            confidence: 0.91,
          },
        ],
      },
    ],
    timingGaps: [],
    sentenceCount: 1,
    wordCount: 1,
    gapCount: 0,
    repeatedLinesPreserved: true,
  })
  assert.equal(good.reviewRequired, false)
  assert.deepEqual(good.reviewReasons, [])
  assert.equal(good.sentences[0]!.words[0]!.reviewRequired, false)
})

test('缺失词级证据标注待核并保留缺词原因', () => {
  const noWords = buildTimestampedDraft({
    ...syntheticTimeline(),
    sentences: [
      {
        index: 0,
        text: '無詞',
        simplifiedText: '无词',
        normalizedText: '无词',
        beginMs: null,
        endMs: null,
        timingGap: true,
        timingReason: 'word_timestamps_missing',
        words: [],
      },
    ],
    timingGaps: [{ sentenceIndex: 0, wordIndex: null, reason: 'word_timestamps_missing', text: '無詞' }],
    sentenceCount: 1,
    wordCount: 0,
    gapCount: 1,
  })
  assert.equal(noWords.reviewRequired, true)
  assert.ok(noWords.sentences[0]!.reviewReasons.includes('missing_word_evidence'))
  assert.ok(noWords.sentences[0]!.reviewReasons.includes('word_timestamps_missing'))
})

type TimelineWord = NonNullable<SpeechTranscriptionView['timeline']>['sentences'][number]['words'][number]

function word(
  index: number,
  text: string,
  beginMs: number | null,
  endMs: number | null,
  confidence: number | null,
): TimelineWord {
  return {
    index,
    text,
    punctuation: '',
    simplifiedText: text,
    simplifiedPunctuation: '',
    normalizedText: text,
    beginMs,
    endMs,
    timingGap: false,
    timingReason: null,
    confidence,
  }
}

function gapWord(index: number, text: string): TimelineWord {
  return {
    ...word(index, text, null, null, null),
    timingGap: true,
    timingReason: 'missing_word_timing',
  }
}

function syntheticTimeline(): NonNullable<SpeechTranscriptionView['timeline']> {
  return {
    schemaVersion: '1.0',
    text: '今天天氣很好，\n今天天氣很好，',
    simplifiedText: '今天天气很好，\n今天天气很好，',
    normalizedText: '今天天气很好今天天气很好',
    sentences: [
      {
        index: 0,
        text: '今天天氣很好，',
        simplifiedText: '今天天气很好，',
        normalizedText: '今天天气很好',
        beginMs: 0,
        endMs: 2400,
        timingGap: false,
        timingReason: null,
        words: [
          word(0, '今天', 0, 700, 0.99),
          word(1, '天氣', 700, 1400, 0.98),
          word(2, '很好', 1400, 2400, 0.97),
        ],
      },
      {
        index: 1,
        text: '今天天氣很好，',
        simplifiedText: '今天天气很好，',
        normalizedText: '今天天气很好',
        beginMs: 6000,
        endMs: 8400,
        timingGap: false,
        timingReason: null,
        words: [word(0, '今天', 6000, 6700, 0.97), gapWord(1, '天氣'), word(2, '很好', 7400, 8400, 0.95)],
      },
    ],
    timingGaps: [{ sentenceIndex: 1, wordIndex: 1, reason: 'missing_word_timing', text: '天氣' }],
    sentenceCount: 2,
    wordCount: 6,
    gapCount: 1,
    repeatedLinesPreserved: true,
  }
}

test('重复句仅后句缺末字的词级证据时，保留原句和词时码并标明待核', () => {
  const timeline = syntheticTimeline()
  const draft = buildTimestampedDraft({
    ...timeline,
    sentences: [
      timeline.sentences[0]!,
      {
        ...timeline.sentences[1]!,
        words: [word(0, '今天天气很', 6000, 8100, 0.99)],
      },
    ],
    timingGaps: [],
    gapCount: 0,
    wordCount: 4,
  })
  assert.equal(draft.reviewRequired, true)
  assert.deepEqual(draft.reviewReasons, ['missing_word_evidence'])
  assert.equal(draft.sentences[0]!.reviewRequired, false)
  const second = draft.sentences[1]!
  assert.equal(second.reviewRequired, true)
  assert.deepEqual(second.reviewReasons, ['missing_word_evidence'])
  assert.equal(second.text, '今天天氣很好，')
  assert.equal(second.endMs, 8400)
  assert.equal(second.words.length, 1)
  assert.equal(second.words[0]!.endMs, 8100)
})
