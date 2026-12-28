import './support/jm-004-hotwords.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildTranscribePayload,
  defaultTranscriptionMode,
  formatByteSize,
  formatClockSeconds,
  formatMsClock,
  isActiveTranscriptionStatus,
  keywordCounts,
  keywordMappingTargets,
  normalizeKeywords,
  parseTranscribeModelOption,
  progressStepIndex,
  segmentListenWindow,
  speechEditableFields,
  transcriptionModeError,
  transcriptionModes,
  transcriptionStatusLabel,
} from '../lib/jm-transcription-form.ts'
import {
  assertTranscriptionResponseParsing,
  assertUploadGrantAndPreviewParsing,
  FIELDS,
  speechProfile,
} from './support/jm-transcription-model-fixtures.mts'

test('热词边界与归一：600 字 60 个通过，超限与控制字符拒绝', () => {
  assert.deepEqual(normalizeKeywords('甲, 乙\n甲；丙'), { ok: true, value: '甲，乙，丙' })
  const sixty = Array.from({ length: 60 }, (_, index) => `词${index}`).join('，')
  assert.deepEqual(normalizeKeywords(sixty), { ok: true, value: sixty })
  const sixtyOne = Array.from({ length: 61 }, (_, index) => `词${index}`).join('，')
  assert.deepEqual(normalizeKeywords(sixtyOne), { ok: false, message: '关键词最多60个' })
  assert.deepEqual(normalizeKeywords('词'.repeat(600)), { ok: true, value: '词'.repeat(600) })
  assert.deepEqual(normalizeKeywords('词'.repeat(601)), {
    ok: false,
    message: '关键词最多600字，请只填写人名、地名、品牌和专业词',
  })
  assert.deepEqual(normalizeKeywords('甲\u0001乙'), { ok: false, message: '关键词格式不合法' })
  assert.deepEqual(keywordCounts('甲, 乙; 甲'), { chars: 7, count: 2 })
  assert.deepEqual(keywordCounts('  '), { chars: 0, count: 0 })
})

test('JM-004 模式列表、初选与提交同时遵守长度和枚举', () => {
  for (const [limit, expected, initial] of [
    [{ maxLength: 4 }, [], ''],
    [{ maxLength: 5 }, ['small'], 'small'],
    [{ minLength: 6 }, ['medium'], 'medium'],
  ] as const) {
    for (const field of [FIELDS.transcribeModel, { type: 'string' as const, required: false }]) {
      const parameters = { transcribeModel: { ...field, ...limit } }
      assert.deepEqual(transcriptionModes(parameters), expected)
      assert.equal(defaultTranscriptionMode(parameters), initial)
      const result = buildTranscribePayload({
        profile: speechProfile({ parameters }),
        values: {},
        transcribeModel: initial,
        keywords: '',
      })
      assert.equal(result.ok, initial !== '')
    }
  }
  const incompatible = { transcribeModel: { ...FIELDS.transcribeModel, enum: ['small'], minLength: 6 } }
  assert.deepEqual(transcriptionModes(incompatible), [])
  assert.equal(defaultTranscriptionMode(incompatible), '')
})

test('热词专用字段不重复出现在普通参数中', () => {
  assert.deepEqual(speechEditableFields(FIELDS), { language: FIELDS.language })
  assert.deepEqual(
    speechEditableFields({
      ...FIELDS,
      hints: { type: 'string', required: false },
      prompt: { type: 'string', required: false },
    }),
    { language: FIELDS.language },
  )
  assert.deepEqual(keywordMappingTargets(FIELDS), ['keywords'])
  assert.deepEqual(keywordMappingTargets({ hints: { type: 'string', required: false } }), ['hints'])
  assert.deepEqual(
    keywordMappingTargets({
      prompt: { type: 'string', required: false },
      hints: { type: 'string', required: false },
    }),
    ['prompt', 'hints'],
  )
})

test('识别模式按档案枚举和长度校验', () => {
  assert.deepEqual(transcriptionModes(FIELDS), ['small', 'medium'])
  assert.equal(defaultTranscriptionMode(FIELDS), 'medium')
  assert.deepEqual(
    transcriptionModes({ transcribeModel: { type: 'enum', required: true, enum: ['small'] } }),
    ['small'],
  )
  assert.equal(
    defaultTranscriptionMode({ transcribeModel: { type: 'enum', required: true, enum: ['small'] } }),
    'small',
  )
  assert.deepEqual(transcriptionModes({ language: FIELDS.language }), [])
  assert.equal(defaultTranscriptionMode({ language: FIELDS.language }), 'medium')
  assert.deepEqual(transcriptionModes({ transcribeModel: { type: 'enum', required: true } }), [
    'small',
    'medium',
  ])
  assert.equal(transcriptionModeError({ language: FIELDS.language }, 'medium'), null)
  assert.match(transcriptionModeError({ language: FIELDS.language }, 'small') ?? '', /不支持识别模式 small/u)
  assert.equal(
    transcriptionModeError({ transcribeModel: { type: 'enum', required: true, enum: ['small'] } }, 'small'),
    null,
  )
  assert.match(
    transcriptionModeError(
      { transcribeModel: { type: 'enum', required: true, enum: ['small'] } },
      'medium',
    ) ?? '',
    /请选择档案允许的模式/u,
  )
  assert.match(
    transcriptionModeError(
      { transcribeModel: { type: 'string', required: false, maxLength: 4 } },
      'medium',
    ) ?? '',
    /不能超过 4/u,
  )
})

test('提交参数过滤专用字段，保留模式、热词与模型参数', () => {
  const result = buildTranscribePayload({
    profile: speechProfile(),
    values: { language: 'zh' },
    transcribeModel: 'small',
    keywords: '甲,乙',
  })
  assert.deepEqual(result, {
    ok: true,
    value: {
      modelProfileKey: 'speech-primary',
      modelParameters: { language: 'zh' },
      transcribeModel: 'small',
      keywords: '甲，乙',
    },
  })
  assert.deepEqual(parseTranscribeModelOption('small'), 'small')
  assert.equal(parseTranscribeModelOption('large'), undefined)
  const unavailable = buildTranscribePayload({
    profile: speechProfile({ available: false, unavailableReason: 'MODEL_PROFILE_DISABLED' }),
    values: {},
    transcribeModel: 'medium',
    keywords: '',
  })
  assert.equal(unavailable.ok, false)
  const invalid = buildTranscribePayload({
    profile: speechProfile(),
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: 'x'.repeat(601),
  })
  assert.equal(invalid.ok, false)
})

test('只声明语言的档案拒绝无法发送的模式和热词，支持 hints/prompt 的档案可提交', () => {
  const languageOnly = speechProfile({ parameters: { language: FIELDS.language } })
  const baseline = buildTranscribePayload({
    profile: languageOnly,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '',
  })
  assert.equal(baseline.ok, true)
  const small = buildTranscribePayload({
    profile: languageOnly,
    values: { language: 'zh' },
    transcribeModel: 'small',
    keywords: '',
  })
  assert.equal(small.ok, false)
  if (!small.ok) assert.match(small.message, /不支持识别模式 small/u)
  const keywords = buildTranscribePayload({
    profile: languageOnly,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '合成词',
  })
  assert.equal(keywords.ok, false)
  if (!keywords.ok) assert.match(keywords.message, /不支持热词/u)
  for (const field of ['hints', 'prompt'] as const) {
    const profile = speechProfile({
      parameters: {
        language: FIELDS.language,
        [field]: { type: 'string', required: false },
      },
    })
    assert.deepEqual(keywordMappingTargets(profile.parameters), [field])
    const payload = buildTranscribePayload({
      profile,
      values: { language: 'zh' },
      transcribeModel: 'medium',
      keywords: '合成词',
    })
    assert.equal(payload.ok, true)
  }
})

test('hints 映射按码点计算 400 上限', () => {
  const hintsProfile = speechProfile({
    parameters: {
      language: FIELDS.language,
      hints: { type: 'string', required: false, maxLength: 1000 },
    },
  })
  const atBoundary = '𠀀'.repeat(207) + '词'.repeat(185)
  assert.equal(atBoundary.length, 599)
  assert.equal(Array.from(atBoundary).length, 392)
  const hintsOk = buildTranscribePayload({
    profile: hintsProfile,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: atBoundary,
  })
  assert.equal(hintsOk.ok, true)
  const hintsTooLong = buildTranscribePayload({
    profile: hintsProfile,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: atBoundary + '词',
  })
  assert.equal(hintsTooLong.ok, false)
  if (!hintsTooLong.ok) assert.match(hintsTooLong.message, /400 码点/u)
})

test('prompt 映射遵守单条 400 码点上限，原始 keywords 保留 600 字边界', () => {
  const promptProfile = speechProfile({
    parameters: {
      language: FIELDS.language,
      prompt: { type: 'string', required: false, maxLength: 1000 },
    },
  })
  const promptOk = buildTranscribePayload({
    profile: promptProfile,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '词'.repeat(378),
  })
  assert.equal(promptOk.ok, true)
  const promptTooLong = buildTranscribePayload({
    profile: promptProfile,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '词'.repeat(379),
  })
  assert.equal(promptTooLong.ok, false)
  if (!promptTooLong.ok) assert.match(promptTooLong.message, /400 码点/u)
  const rawKeywords = buildTranscribePayload({
    profile: speechProfile(),
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '词'.repeat(600),
  })
  assert.equal(rawKeywords.ok, true)
})

test('模式枚举显式限制与缺省值的提交行为', () => {
  const unsupportedEnum = speechProfile({
    parameters: {
      language: FIELDS.language,
      transcribeModel: { type: 'enum', required: false, enum: ['large'] },
    },
  })
  const blocked = buildTranscribePayload({
    profile: unsupportedEnum,
    values: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '',
  })
  assert.equal(blocked.ok, false)
  if (!blocked.ok) assert.match(blocked.message, /请选择档案允许的模式/u)
  const enumWithoutValues = speechProfile({
    parameters: {
      language: FIELDS.language,
      transcribeModel: { type: 'enum', required: false },
    },
  })
  const allowed = buildTranscribePayload({
    profile: enumWithoutValues,
    values: { language: 'zh' },
    transcribeModel: 'small',
    keywords: '',
  })
  assert.equal(allowed.ok, true)
})

test('时间与进度辅助：时钟格式、回听窗口与阶段索引', () => {
  assert.equal(formatClockSeconds(0), '0:00')
  assert.equal(formatClockSeconds(9.99), '0:09')
  assert.equal(formatClockSeconds(61), '1:01')
  assert.equal(formatMsClock(4280), '0:04')
  assert.equal(formatMsClock(5760), '0:05')
  assert.equal(formatMsClock(null), '--:--')
  assert.deepEqual(segmentListenWindow(0, 4280), { startSeconds: 0, stopSeconds: 4.48 })
  assert.deepEqual(segmentListenWindow(5760, 9720), { startSeconds: 5.61, stopSeconds: 9.92 })
  assert.equal(segmentListenWindow(null, 1000), null)
  assert.equal(progressStepIndex('extracting'), 0)
  assert.equal(progressStepIndex('loading'), 1)
  assert.equal(progressStepIndex('decoding'), 2)
  assert.equal(progressStepIndex('saving'), 3)
  assert.equal(progressStepIndex('complete'), 4)
  assert.equal(progressStepIndex('failed'), -1)
  assert.equal(isActiveTranscriptionStatus('normalizing'), true)
  assert.equal(isActiveTranscriptionStatus('succeeded'), false)
  assert.equal(transcriptionStatusLabel('transcribing'), '文字识别中')
  assert.equal(formatByteSize(1536), '1.5 KB')
})

test('响应解析：保留两遍台词与全部校对字段，拒绝残缺或非法形状', () => {
  assertTranscriptionResponseParsing()
})

test('上传、回听授权与标点预览响应严格校验', () => {
  assertUploadGrantAndPreviewParsing()
})

test('JM-004 扩展汉字按码点计数，映射后再检查供应商上限', () => {
  const keywords = '𠀀'.repeat(600)
  assert.deepEqual(keywordCounts(keywords), { chars: 600, count: 1 })
  assert.deepEqual(normalizeKeywords(keywords), { ok: true, value: keywords })
  assert.equal(normalizeKeywords(keywords + '甲').ok, false)
  const profile = speechProfile({ parameters: { hints: { type: 'string', required: false } } })
  const input = { profile, values: {}, transcribeModel: 'medium' }
  assert.equal(buildTranscribePayload({ ...input, keywords: '𠀀'.repeat(392) }).ok, true)
  assert.equal(buildTranscribePayload({ ...input, keywords: '𠀀'.repeat(393) }).ok, false)
})

test('JM-004 空热词检查档案默认 hints，用户输入覆盖默认值', () => {
  for (const fallback of ['  ', '词'.repeat(401)]) {
    const profile = speechProfile({
      parameters: { hints: { type: 'string', required: false, default: fallback } },
    })
    const input = { profile, values: {}, transcribeModel: 'medium' }
    assert.equal(buildTranscribePayload({ ...input, keywords: '' }).ok, false)
    assert.equal(buildTranscribePayload({ ...input, keywords: '末字' }).ok, true)
  }
})

test('百炼表单保留显式热词权重，专用词序去重且保留末字', () => {
  const profile = speechProfile({
    provider: 'bailian',
    modelId: 'qwen-audio-3.0-asr-flash',
    parameters: {
      keywords: FIELDS.keywords,
      prompt: { type: 'string', required: false },
      hotwordWeight: { type: 'integer', required: false },
    },
  })
  const result = buildTranscribePayload({
    profile,
    values: { hotwordWeight: '3' },
    transcribeModel: 'medium',
    keywords: '合成词,末字、合成词',
  })
  assert.deepEqual(result, {
    ok: true,
    value: {
      modelProfileKey: profile.profileKey,
      modelParameters: { hotwordWeight: 3 },
      keywords: '合成词，末字',
      transcribeModel: 'medium',
    },
  })
})

test('JM-004 百炼双提示合计 400 码点保留末字，402 码点阻止提交', () => {
  const text = { type: 'string', required: false } as const
  const profile = speechProfile({ provider: 'bailian', parameters: { hints: text, prompt: text } })
  const input = { profile, values: {}, transcribeModel: 'medium' }
  const keywords = '𠀀'.repeat(185)
  const accepted = buildTranscribePayload({ ...input, keywords })
  assert.ok(accepted.ok)
  assert.equal(accepted.value.keywords, keywords)
  const rejected = buildTranscribePayload({ ...input, keywords: keywords + '末' })
  assert.ok(!rejected.ok)
  assert.match(rejected.message, /百炼转写提示合计 402 码点，最多 400 码点/u)
})

test('百炼表单累计提示别名及默认值，显式输入覆盖默认值', () => {
  const text = { type: 'string', required: false } as const
  const parameters = { hints: text, prompt: text, input_text: { ...text, default: '000' }, inputText: text }
  const profile = speechProfile({ provider: 'bailian', parameters })
  const input = { profile, keywords: '𠀀'.repeat(183), transcribeModel: 'medium' }
  const check = (values: Record<string, string>) => buildTranscribePayload({ ...input, values })
  assert.equal(check({ inputText: '末' }).ok, true)
  const over = check({ inputText: '末字' })
  assert.ok(!over.ok)
  assert.match(over.message, /合计 401 码点，最多 400 码点/u)
  assert.equal(check({ inputText: '末字', input_text: '零' }).ok, true)
  const generic = { ...input, profile: speechProfile({ parameters }) }
  assert.ok(buildTranscribePayload({ ...generic, values: { inputText: '末字' } }).ok)
})
