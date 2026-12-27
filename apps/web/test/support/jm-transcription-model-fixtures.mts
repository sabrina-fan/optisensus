import assert from 'node:assert/strict'
import {
  parseBenchmarkCompleteEnvelope,
  parsePunctuationPreviewEnvelope,
  parseReadGrantEnvelope,
  parseTranscriptionEnvelope,
  parseTranscriptionStateEnvelope,
  parseUploadTicketEnvelope,
} from '../../lib/jm-transcription-parse.ts'
import type { ModelCapability } from '../../lib/model-settings-model.ts'

export const FIELDS = {
  language: { type: 'string' as const, required: false, default: 'zh' },
  transcribeModel: { type: 'enum' as const, required: false, enum: ['small', 'medium'] },
  keywords: { type: 'string' as const, required: false },
}

export function speechProfile(overrides: Partial<ModelCapability> = {}): ModelCapability {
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

export function assertTranscriptionResponseParsing(): void {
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
}

export function assertUploadGrantAndPreviewParsing(): void {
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
}
