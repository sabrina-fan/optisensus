import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildTranscribePayload,
  formatByteSize,
  formatClockSeconds,
  formatMsClock,
  isActiveTranscriptionStatus,
  keywordCounts,
  normalizeKeywords,
  parseTranscribeModelOption,
  progressStepIndex,
  segmentListenWindow,
  speechEditableFields,
  transcriptionStatusLabel,
} from '../lib/jm-transcription-form.ts'
import {
  parseBenchmarkCompleteEnvelope,
  parsePunctuationPreviewEnvelope,
  parseReadGrantEnvelope,
  parseTranscriptionEnvelope,
  parseTranscriptionStateEnvelope,
  parseUploadTicketEnvelope,
} from '../lib/jm-transcription-parse.ts'
import type { ModelCapability } from '../lib/model-settings-model.ts'

const FIELDS = {
  language: { type: 'string' as const, required: false, default: 'zh' },
  transcribeModel: { type: 'enum' as const, required: false, enum: ['small', 'medium'] },
  keywords: { type: 'string' as const, required: false },
}

function speechProfile(overrides: Partial<ModelCapability> = {}): ModelCapability {
  return {
    profileKey: 'speech-primary',
    purpose: 'speech.transcribe',
    displayName: '合成语音转写模型',
    provider: 'http',
    modelId: 'synthetic-speech-v1',
    capabilities: ['speech.transcribe'],
    configVersion: 1,
    parameters: FIELDS,
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    ...overrides,
  } as ModelCapability
}

function sampleSegment(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    index: 0,
    text: '今天天气很好，我们一起去公园散步。',
    rawText: '今天天氣很好,我們一起去公園散步。',
    beginMs: 0,
    endMs: 4280,
    needsReview: true,
    reasons: ['部分词语把握较低'],
    uncertainWords: ['公园'],
    timingGap: false,
    timingReason: null,
    ...overrides,
  }
}

function sampleTranscription(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'succeeded',
    transcriptionId: 'spc_sim_1',
    profileKey: 'speech-primary',
    parameters: { language: 'zh' },
    transcribeModel: 'medium',
    keywords: '合成词',
    progress: {
      stage: 'complete',
      message: 'complete',
      startedAt: '2026-12-24T10:00:00.000Z',
      stageStartedAt: '2026-12-24T10:00:00.000Z',
      advancedAt: '2026-12-24T10:00:05.000Z',
      updatedAt: '2026-12-24T10:00:05.000Z',
      processedSeconds: 10,
      totalSeconds: 10,
      percent: 100,
    },
    originalText: '今天天气很好，我们一起去公园散步。今天天气很好，我们一起去公园散步。',
    rawText: '今天天氣很好,我們一起去公園散步。\n今天天氣很好,我們一起去公園散步。',
    beforePunctuation: '今天天气很好,我们一起去公园散步。今天天气很好,我们一起去公园散步。',
    segments: [sampleSegment(), sampleSegment({ index: 1, beginMs: 5760, endMs: 9720 })],
    punctuationChanges: [{ position: 6, from: ',', to: '，', startMs: 0, endMs: 2400, reason: '标点规范化' }],
    timelineSummary: {
      schemaVersion: '1.0',
      sentenceCount: 2,
      wordCount: 16,
      gapCount: 0,
      repeatedLinesPreserved: true,
    },
    reviewCount: 2,
    note: '两遍台词均保留',
    error: null,
    backups: [
      {
        fileName: '重新识别前文案_20261224-100000_abcdef.txt',
        text: '旧校订稿',
        createdAt: '2026-12-24T10:00:00.000Z',
      },
    ],
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:05.000Z',
    completedAt: '2026-12-24T10:00:05.000Z',
    ...overrides,
  }
}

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

test('提交参数过滤专用字段，保留模式、热词与模型参数', () => {
  assert.deepEqual(speechEditableFields(FIELDS), { language: FIELDS.language })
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
  const state = parseTranscriptionStateEnvelope({
    status: 'ok',
    transcription: sampleTranscription(),
    benchmark: {
      fileName: '合成10秒重复口播.mp4',
      contentType: 'video/mp4',
      byteSize: 40,
      sha256: 'a'.repeat(64),
      createdAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T10:00:01.000Z',
    },
  })
  assert.ok(state)
  assert.equal(state.transcription?.originalText?.split('今天天气很好').length, 3)
  assert.equal(state.transcription?.segments.length, 2)
  assert.equal(state.transcription?.segments[1]?.beginMs, 5760)
  assert.equal(state.transcription?.backups[0]?.fileName, '重新识别前文案_20261224-100000_abcdef.txt')
  const envelope = parseTranscriptionEnvelope({ status: 'ok', transcription: sampleTranscription() })
  assert.equal(envelope?.transcriptionId, 'spc_sim_1')
  assert.equal(
    parseTranscriptionEnvelope({ status: 'ok', transcription: sampleTranscription({ status: 'unknown' }) }),
    undefined,
  )
  assert.equal(
    parseTranscriptionEnvelope({ status: 'ok', transcription: sampleTranscription({ segments: 'bad' }) }),
    undefined,
  )
  const invalidProgress = sampleTranscription({ progress: { stage: 'queued', message: 'x' } })
  assert.equal(parseTranscriptionEnvelope({ status: 'ok', transcription: invalidProgress }), undefined)
  assert.equal(parseTranscriptionStateEnvelope({ status: 'ok', benchmark: null }), undefined)
})

function assertUploadTicketParsing(): void {
  const ticket = parseUploadTicketEnvelope({
    status: 'ok',
    upload: {
      uploadId: 'upload-1',
      fileName: 'sample.mp4',
      contentType: 'video/mp4',
      byteSize: 40,
      partSizeBytes: 8,
      partCount: 5,
      uploadGrant: { url: 'http://127.0.0.1/put', method: 'PUT', expiresAt: '2026-12-24T10:00:00.000Z' },
    },
  })
  assert.equal(ticket?.partCount, 5)
  assert.equal(
    parseUploadTicketEnvelope({
      status: 'ok',
      upload: { ...ticket, uploadGrant: { url: 'x', method: 'POST', expiresAt: 'y' } },
    }),
    undefined,
  )
}

test('上传、回听授权与标点预览响应严格校验', () => {
  assertUploadTicketParsing()
  const benchmark = parseBenchmarkCompleteEnvelope({
    status: 'ok',
    benchmark: {
      fileName: 'sample.mp4',
      contentType: 'video/mp4',
      byteSize: 40,
      sha256: 'b'.repeat(64),
      createdAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T10:00:01.000Z',
    },
  })
  assert.equal(benchmark?.sha256, 'b'.repeat(64))
  const grant = parseReadGrantEnvelope({
    status: 'ok',
    grant: {
      url: 'http://127.0.0.1/object',
      method: 'GET',
      expiresAt: '2026-12-24T10:01:00.000Z',
      purpose: 'preview',
      versionId: 'ver-1',
    },
  })
  assert.equal(grant?.purpose, 'preview')
  assert.equal(parseReadGrantEnvelope({ status: 'ok', grant: { url: '' } }), undefined)
  const preview = parsePunctuationPreviewEnvelope({
    status: 'ok',
    text: '今天天气很好，我们一起去公园散步。',
    changed: true,
    note: '已辅助补标点，仅调整标点、未改字词；请回听确认断句。',
    changes: [{ position: 6, from: ',', to: '，', startMs: 0, endMs: null, reason: '标点规范化' }],
  })
  assert.equal(preview?.changed, true)
  assert.equal(preview?.changes[0]?.to, '，')
  const invalid = parsePunctuationPreviewEnvelope({
    status: 'ok',
    text: 1,
    changed: true,
    note: '',
    changes: [],
  })
  assert.equal(invalid, undefined)
})
