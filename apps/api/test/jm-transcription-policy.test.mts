import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JmError } from '../src/jm/errors.ts'
import type { ModelCapabilityView } from '../src/mp-005-views.ts'
import type { SpeechTranscriptionView } from '../src/mp-006-views.ts'
import {
  TRANSCRIPTION_PROGRESS_COMPLETE,
  TRANSCRIPTION_PROGRESS_DECODING,
  TRANSCRIPTION_PROGRESS_EXTRACTING,
  TRANSCRIPTION_PROGRESS_QUEUED,
  TRANSCRIPTION_PROGRESS_SAVING,
  advanceProgress,
  appendScriptBackup,
  backupFileName,
  backupStamp,
  completeProgress,
  initialProgress,
  mergeSpeechModelParameters,
  modelAvailabilityError,
  parseBenchmarkUploadBody,
  parsePunctuationPreviewBody,
  parseTranscribeBody,
  parseTranscribeOptions,
  progressForRemote,
  remoteFailureMessage,
  totalSecondsOf,
  validatePreviewScript,
} from '../src/jm/transcription-policy.ts'
import { speechProfileParameters } from './support/jm-004-transcription-fixtures.mts'

const NOW = new Date('2026-12-24T08:00:00.000Z')

function assertInvalidTranscribeBodies(): void {
  for (const invalid of [
    { modelProfileKey: 'speech-primary', transcribeModel: 'large' },
    { modelProfileKey: 'speech-primary', keywords: 12 },
    { modelProfileKey: 'speech-primary', keywords: 'a\u0007b' },
    { modelProfileKey: 'speech-primary', modelParameters: [] },
    {},
    { modelProfileKey: 'bad/key' },
  ]) {
    assert.equal(parseTranscribeBody(invalid).ok, false, JSON.stringify(invalid))
  }
}

test('转写选项解析默认值、模式与热词边界，身份字段篡改单独标记', () => {
  const minimal = parseTranscribeBody({ modelProfileKey: 'speech-primary' })
  assert.equal(minimal.ok, true)
  if (minimal.ok) {
    assert.equal(minimal.value.transcribeModel, 'medium')
    assert.equal(minimal.value.keywords, '')
    assert.deepEqual(minimal.value.modelParameters, {})
  }
  const small = parseTranscribeBody({
    modelProfileKey: 'speech-primary',
    transcribeModel: 'small',
    keywords: ' 合成词，合成词, 地名;专业词\n品牌 ',
    modelParameters: { language: 'zh' },
  })
  assert.equal(small.ok, true)
  if (small.ok) {
    assert.equal(small.value.transcribeModel, 'small')
    assert.equal(small.value.keywords, '合成词，地名，专业词，品牌')
    assert.deepEqual(small.value.modelParameters, { language: 'zh' })
  }
  const maxKeywords = parseTranscribeBody({ modelProfileKey: 'speech-primary', keywords: '甲'.repeat(600) })
  assert.equal(maxKeywords.ok, true)
  const tooLong = parseTranscribeBody({ modelProfileKey: 'speech-primary', keywords: '甲'.repeat(601) })
  assert.equal(tooLong.ok, false)
  if (!tooLong.ok) {
    assert.equal(tooLong.code, 'JM_TRANSCRIPTION_OPTIONS_INVALID')
    assert.ok(tooLong.message?.includes('关键词最多600字'))
  }
  const terms60 = Array.from({ length: 60 }, (_, index) => `词${index}`).join(',')
  const maxTerms = parseTranscribeBody({ modelProfileKey: 'speech-primary', keywords: terms60 })
  assert.equal(maxTerms.ok, true)
  const tooMany = parseTranscribeBody({
    modelProfileKey: 'speech-primary',
    keywords: Array.from({ length: 61 }, (_, index) => `词${index}`).join(','),
  })
  assert.equal(tooMany.ok, false)
  if (!tooMany.ok) assert.equal(tooMany.message, '关键词最多60个')
  assertInvalidTranscribeBodies()
  const missing = parseTranscribeBody({})
  assert.equal(!missing.ok && missing.code, 'JM_MODEL_REQUIRED')
  const badParams = parseTranscribeBody({ modelProfileKey: 'speech-primary', modelParameters: [] })
  assert.equal(!badParams.ok && badParams.code, 'JM_MODEL_PARAMETERS_INVALID')
  const tampered = parseTranscribeBody({ modelProfileKey: 'speech-primary', workspaceId: 'ws-forged' })
  assert.equal(tampered.ok, false)
  if (!tampered.ok) assert.equal(tampered.tampered, true)
  assert.deepEqual(parseTranscribeOptions({ transcribeModel: 'small', keywords: '合成词, 地名' }), {
    transcribeModel: 'small',
    keywords: '合成词，地名',
  })
  assert.throws(
    () => parseTranscribeOptions({ transcribeModel: 'large' }),
    (error: unknown) => error instanceof JmError && error.code === 'JM_TRANSCRIPTION_OPTIONS_INVALID',
  )
})

test('语音模型参数合并只注入定义兼容字段并使用默认值', () => {
  const withOptions = mergeSpeechModelParameters(
    speechProfileParameters,
    { language: 'zh', transcribeModel: 'small', keywords: '旧词' },
    { transcribeModel: 'small', keywords: '合成词，地名' },
  )
  assert.equal(withOptions.ok, true)
  if (withOptions.ok) {
    assert.deepEqual(withOptions.value, {
      language: 'zh',
      transcribeModel: 'small',
      keywords: '合成词，地名',
    })
  }
  const defaults = mergeSpeechModelParameters(
    speechProfileParameters,
    {},
    {
      transcribeModel: 'medium',
      keywords: '',
    },
  )
  assert.equal(defaults.ok, true)
  if (defaults.ok) {
    assert.deepEqual(defaults.value, { language: 'zh', transcribeModel: 'medium', keywords: '' })
  }
})

test('仅声明语言的语音档案拒绝自选模式和热词', () => {
  const onlyLanguage = { language: { type: 'string' as const, required: false, default: 'zh' } }
  const languageDefaults = mergeSpeechModelParameters(
    onlyLanguage,
    {},
    {
      transcribeModel: 'medium',
      keywords: '',
    },
  )
  assert.equal(languageDefaults.ok, true)
  if (languageDefaults.ok) assert.deepEqual(languageDefaults.value, { language: 'zh' })
  const unsupportedMode = mergeSpeechModelParameters(
    onlyLanguage,
    {},
    { transcribeModel: 'small', keywords: '' },
  )
  assert.equal(unsupportedMode.ok, false)
  if (!unsupportedMode.ok) assert.ok(unsupportedMode.message.includes('不支持识别模式 small'))
  const unsupportedKeywords = mergeSpeechModelParameters(
    onlyLanguage,
    {},
    { transcribeModel: 'medium', keywords: '合成词' },
  )
  assert.equal(unsupportedKeywords.ok, false)
  if (!unsupportedKeywords.ok) assert.ok(unsupportedKeywords.message.includes('不支持热词'))
})

test('热词按档案映射为 keywords、hints 或 prompt', () => {
  const partial = mergeSpeechModelParameters(
    { keywords: { type: 'string', required: false } },
    {},
    {
      transcribeModel: 'medium',
      keywords: '合成词',
    },
  )
  assert.equal(partial.ok, true)
  if (partial.ok) assert.deepEqual(partial.value, { keywords: '合成词' })
  const mappedHints = mergeSpeechModelParameters(
    { hints: { type: 'string', required: false, maxLength: 100 } },
    {},
    { transcribeModel: 'medium', keywords: '合成词，地名' },
  )
  assert.equal(mappedHints.ok, true)
  if (mappedHints.ok) assert.deepEqual(mappedHints.value, { hints: '可能出现的词语：合成词，地名' })
  const mappedPrompt = mergeSpeechModelParameters(
    { prompt: { type: 'string', required: false, maxLength: 100 } },
    {},
    { transcribeModel: 'medium', keywords: '合成词，地名' },
  )
  assert.equal(mappedPrompt.ok, true)
  if (mappedPrompt.ok) {
    assert.deepEqual(mappedPrompt.value, {
      prompt: '大家好，今天和大家聊一聊。可能出现的词语：合成词，地名。',
    })
  }
  const mappedDefaultPrompt = mergeSpeechModelParameters(
    { prompt: { type: 'string', required: true, minLength: 1 } },
    {},
    { transcribeModel: 'medium', keywords: '' },
  )
  assert.equal(mappedDefaultPrompt.ok, true)
  if (mappedDefaultPrompt.ok) {
    assert.deepEqual(mappedDefaultPrompt.value, { prompt: '大家好，今天和大家聊一聊。' })
  }
})

test('语音模型拒绝定义外参数', () => {
  const unknown = mergeSpeechModelParameters(
    {},
    { language: 'zh' },
    {
      transcribeModel: 'medium',
      keywords: '',
    },
  )
  assert.equal(unknown.ok, false)
  if (!unknown.ok) assert.ok(unknown.message.includes('不在模型定义内'))
})

test('对标视频上传解析校验扩展名、类型与大小，标点预览限制脚本输入', () => {
  const valid = parseBenchmarkUploadBody({
    fileName: '合成样片.mp4',
    contentType: 'VIDEO/MP4',
    byteSize: 1024,
  })
  assert.equal(valid.ok, true)
  if (valid.ok)
    assert.deepEqual(valid.value, { fileName: '合成样片.mp4', contentType: 'video/mp4', byteSize: 1024 })
  const octet = parseBenchmarkUploadBody({
    fileName: '样片.mov',
    contentType: 'application/octet-stream',
    byteSize: 1,
  })
  assert.equal(octet.ok, true)
  for (const [body, code] of [
    [{ fileName: '样片.txt', contentType: 'video/mp4', byteSize: 10 }, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [{ fileName: 'a/b.mp4', contentType: 'video/mp4', byteSize: 10 }, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [{ fileName: '样片.mp4', contentType: 'audio/mpeg', byteSize: 10 }, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [
      { fileName: '样片.mp4', contentType: 'video/mp4', byteSize: 2 * 1024 * 1024 * 1024 + 1 },
      'JM_UPLOAD_TOO_LARGE',
    ],
    [{ fileName: '样片.mp4', contentType: 'video/mp4', byteSize: 0 }, undefined],
  ] as const) {
    const parsed = parseBenchmarkUploadBody(body)
    assert.equal(parsed.ok, false, body.fileName)
    if (!parsed.ok && code !== undefined) assert.equal(parsed.code, code)
  }
  assert.deepEqual(parsePunctuationPreviewBody(undefined), { ok: true, value: { script: null } })
  assert.deepEqual(parsePunctuationPreviewBody({ script: null }), { ok: true, value: { script: null } })
  assert.deepEqual(parsePunctuationPreviewBody({ script: '合成文案' }), {
    ok: true,
    value: { script: '合成文案' },
  })
  const badType = parsePunctuationPreviewBody({ script: 12 })
  assert.equal(!badType.ok && badType.code, 'JM_SCRIPT_INVALID')
  const tampered = parsePunctuationPreviewBody({ script: 'x', ownerNamespace: 'ns' })
  assert.equal(!tampered.ok && tampered.tampered, true)
  assert.equal(validatePreviewScript('x'.repeat(50_000)), 'x'.repeat(50_000))
  for (const script of ['', '   ', 'x'.repeat(50_001)]) {
    assert.throws(
      () => validatePreviewScript(script),
      (error: unknown) => error instanceof JmError && error.code === 'JM_SCRIPT_INVALID',
    )
  }
})

function profile(overrides: Partial<ModelCapabilityView> = {}): ModelCapabilityView {
  return {
    profileKey: 'speech-primary',
    purpose: 'speech.transcribe',
    displayName: '合成语音模型',
    provider: 'http',
    modelId: 'synthetic-speech-v1',
    capabilities: ['speech.transcribe'],
    configVersion: 1,
    parameters: {},
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    ...overrides,
  }
}

test('模型可用性映射覆盖撤权、过期、停用与不可用', () => {
  assert.equal(modelAvailabilityError(profile()), null)
  const cases: [Partial<ModelCapabilityView>, string][] = [
    [{ authorization: { state: 'revoked', authorized: false, expiresAt: null } }, 'JM_AUTHORIZATION_REVOKED'],
    [
      {
        available: false,
        authorization: { state: 'active', authorized: false, expiresAt: '2020-01-01T00:00:00Z' },
        unavailableReason: 'MODEL_AUTHORIZATION_EXPIRED',
      },
      'JM_AUTHORIZATION_EXPIRED',
    ],
    [{ available: false, unavailableReason: 'MODEL_PROFILE_DISABLED' }, 'JM_MODEL_DISABLED'],
    [{ available: false }, 'JM_MODEL_UNAVAILABLE'],
  ]
  for (const [overrides, code] of cases) {
    const error = modelAvailabilityError(profile(overrides))
    assert.ok(error instanceof JmError)
    assert.equal(error.code, code)
  }
})

test('进度保持不确定百分比、阶段时间稳定，完成后置 100%', () => {
  const initial = initialProgress(NOW)
  assert.equal(initial.stage, 'queued')
  assert.equal(initial.message, TRANSCRIPTION_PROGRESS_QUEUED)
  assert.equal(initial.percent, null)
  assert.equal(initial.totalSeconds, null)
  assert.equal(initial.processedSeconds, 0)
  assert.equal(initial.stageStartedAt, NOW.toISOString())
  const extracting = advanceProgress(initial, { stage: 'extracting', now: new Date('2026-12-24T08:00:05Z') })
  assert.equal(extracting.message, TRANSCRIPTION_PROGRESS_EXTRACTING)
  assert.equal(extracting.stage, 'extracting')
  assert.equal(extracting.startedAt, NOW.toISOString())
  assert.equal(extracting.stageStartedAt, '2026-12-24T08:00:05.000Z')
  assert.equal(extracting.percent, null)
  const decoding = advanceProgress(extracting, { stage: 'decoding', now: new Date('2026-12-24T08:00:10Z') })
  assert.equal(decoding.message, TRANSCRIPTION_PROGRESS_DECODING)
  const same = advanceProgress(decoding, { stage: 'decoding', now: new Date('2026-12-24T08:00:15Z') })
  assert.equal(same.stageStartedAt, decoding.stageStartedAt)
  assert.equal(same.advancedAt, decoding.advancedAt)
  assert.equal(same.updatedAt, '2026-12-24T08:00:15.000Z')
  assert.equal(same.percent, null)
  const complete = completeProgress(same, new Date('2026-12-24T08:00:20Z'), 10)
  assert.equal(complete.stage, 'complete')
  assert.equal(complete.message, TRANSCRIPTION_PROGRESS_COMPLETE)
  assert.equal(complete.percent, 100)
  assert.equal(complete.processedSeconds, 10)
  assert.equal(complete.totalSeconds, 10)
  assert.equal(complete.stageStartedAt, '2026-12-24T08:00:20.000Z')
})

test('远端转写回执解析 10 秒总时长，映射进度阶段及失败原因', () => {
  const initial = initialProgress(NOW)
  const view = (status: SpeechTranscriptionView['status'], audio = true) =>
    ({
      status,
      normalizedAudio: audio
        ? {
            versionId: 'av_sim_0001',
            format: 'wav',
            contentType: 'audio/wav',
            sha256: 'a'.repeat(64),
            byteSize: 32078,
            durationPts: 160_000,
            timeBaseNumerator: 1,
            timeBaseDenominator: 16_000,
          }
        : null,
      error: status === 'failed' ? { code: 'AUDIO_DECODE_FAILED', retryable: false } : null,
    }) as unknown as SpeechTranscriptionView
  assert.equal(totalSecondsOf(view('transcribing')), 10)
  assert.equal(totalSecondsOf(view('failed', false)), null)
  assert.equal(progressForRemote(view('normalizing'), NOW, initial).stage, 'extracting')
  assert.equal(progressForRemote(view('transcribing'), NOW, initial).stage, 'decoding')
  assert.equal(progressForRemote(view('succeeded'), NOW, initial).message, TRANSCRIPTION_PROGRESS_SAVING)
  const failed = progressForRemote(view('failed'), NOW, initial)
  assert.equal(failed.stage, 'failed')
  assert.equal(failed.message, '提取失败：音频解码失败')
  assert.equal(failed.totalSeconds, 10)
  assert.equal(progressForRemote(view('cancelled'), NOW, initial).message, '已取消转写')
  assert.equal(remoteFailureMessage('SPEECH_NOT_CONFIGURED'), '语音转写服务未配置')
  assert.equal(remoteFailureMessage('MODEL_UNAVAILABLE'), '语音模型暂时不可用')
  assert.equal(remoteFailureMessage('E_UNKNOWN'), '模型服务处理失败（E_UNKNOWN）')
  assert.equal(remoteFailureMessage(undefined), '模型服务处理失败')
})

test('重识别前备份文件名按 UTC 生成并保留既有备份，空白原稿不备份', () => {
  const at = new Date('2026-12-24T08:09:10.000Z')
  assert.equal(backupStamp(at), '20261224-080910')
  assert.equal(backupFileName(at, '0a1b2c'), '重新识别前文案_20261224-080910_0a1b2c.txt')
  const existing = [{ fileName: '旧备份.txt', text: '旧稿', createdAt: NOW.toISOString() }]
  const appended = appendScriptBackup(existing, '人工校订稿', at, '0a1b2c')
  assert.equal(appended.length, 2)
  assert.deepEqual(appended[0], existing[0])
  assert.deepEqual(appended[1], {
    fileName: '重新识别前文案_20261224-080910_0a1b2c.txt',
    text: '人工校订稿',
    createdAt: at.toISOString(),
  })
  assert.equal(existing.length, 1)
  const blank = appendScriptBackup(existing, '  \n ', at, '0a1b2c')
  assert.deepEqual(blank, existing)
})

test('JM-004 原版先按码点限制 600 字，再按分隔符去重', () => {
  const keywords = '𠀀'.repeat(600)
  assert.equal(parseTranscribeOptions({ keywords }).keywords, keywords)
  assert.throws(() => parseTranscribeOptions({ keywords: keywords + '甲' }), JmError)
})
