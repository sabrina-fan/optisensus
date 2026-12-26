import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MP006_CONTRACT,
  MP006_PATHS,
  isEmptySpeechActionBody,
  parseSpeechSubmitBody,
  parseTranscriptionId,
  platformTraceId,
} from '../src/mp-006-contract.ts'
import { parseAnalysisResponse } from '../src/mp-006-analysis-views.ts'
import { parseSynthesisResponse, parseTranscriptionResponse } from '../src/mp-006-views.ts'
import {
  analysisResponseWith,
  responseWith,
  sha,
  synthesisResponseWith,
  validAnalysis,
  validSynthesis,
  validTranscription,
} from './support/mp-006-view-fixtures.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const speechSourceFiles = [
  'apps/api/src/mp-006-contract.ts',
  'apps/api/src/mp-006-views.ts',
  'apps/api/src/mp-006-analysis-views.ts',
  'apps/api/src/mp-006-view-primitives.ts',
  'apps/api/src/mp-006-synthesis-views.ts',
  'apps/api/src/speech-gateway.client.ts',
  'apps/api/src/speech-gateway.controller.ts',
  'apps/api/src/speech-gateway.service.ts',
] as const
const forbiddenProviderText =
  /(?:dashscope|bailian|aliyuncs|volces\.com|volcengine|bytedance|api\.openai\.com|api\.anthropic\.com)/iu
const forbiddenModelText =
  /\b(?:gpt-3|gpt-4|qwen|doubao|deepseek|claude|gemini|paraformer|funasr|whisper)\b/iu
const kinds = /\.[cm]?[jt]sx?$/u

function posix(path: string): string {
  return path.split(sep).join('/')
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return kinds.test(entry.name) ? [path] : []
  })
}

test('MP-006 业务语音模块不引入供应商 SDK、中台源码或写死供应商地址与模型', () => {
  for (const file of speechSourceFiles) {
    assert.ok(existsSync(join(root, file)), `缺少语音模块源文件 ${file}`)
  }
  for (const file of speechSourceFiles) {
    const source = readFileSync(join(root, file), 'utf8')
    assert.ok(!forbiddenProviderText.test(source), `${file} 不得写死供应商或地址`)
    assert.ok(!forbiddenModelText.test(source), `${file} 不得写死模型名`)
    assert.ok(!source.includes('tc-agent-runtime'), `${file} 不得引用中台源码`)
  }
  for (const directory of ['apps/api/src', 'apps/web']) {
    for (const file of sourceFiles(join(root, directory))) {
      const relativePath = posix(relative(root, file))
      const source = readFileSync(file, 'utf8')
      assert.ok(
        !/from\s+['"](?:@alicloud\/dashscope|dashscope|@volcengine\/[^'"]*|openai|@anthropic-ai\/sdk|@ai-sdk\/[^'"]*)['"]/u.test(
          source,
        ),
        `${relativePath} 不得导入供应商 SDK`,
      )
    }
  }
  const speechRoots = sourceFiles(join(root, 'apps/api/src'))
    .filter((file) => readFileSync(file, 'utf8').includes('/v1/speech/'))
    .map((file) => posix(relative(root, file)))
  assert.deepEqual(speechRoots, ['apps/api/src/mp-006-contract.ts'])
})

test('MP-006 契约版本、摘要与路由路径固定，并与已复制契约一致', () => {
  const pin = JSON.parse(readFileSync(join(root, 'contracts/mp-006/pin.json'), 'utf8')) as {
    version: string
    sha256: string
  }
  const bytes = readFileSync(join(root, 'contracts/mp-006/openapi.json'))
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(pin.version, '0.5.0')
  assert.equal(pin.sha256, digest)
  assert.equal(MP006_CONTRACT.version, pin.version)
  assert.equal(MP006_CONTRACT.sha256, digest)
  const document = JSON.parse(bytes.toString('utf8')) as {
    info: { version: string }
    paths: Record<string, unknown>
  }
  assert.equal(document.info.version, pin.version)
  for (const template of [
    '/v1/speech/transcriptions',
    '/v1/speech/transcriptions/{transcriptionId}',
    '/v1/speech/transcriptions/{transcriptionId}/cancel',
    '/v1/speech/analyses',
    '/v1/speech/analyses/{analysisId}',
    '/v1/speech/analyses/{analysisId}/cancel',
    '/v1/speech/syntheses',
    '/v1/speech/syntheses/{synthesisId}',
  ]) {
    assert.ok(Object.hasOwn(document.paths, template), template)
  }
  assert.equal(MP006_PATHS.transcriptions, '/v1/speech/transcriptions')
  assert.equal(MP006_PATHS.transcription('spc_1'), '/v1/speech/transcriptions/spc_1')
  assert.equal(MP006_PATHS.cancel('spc_1'), '/v1/speech/transcriptions/spc_1/cancel')
  assert.equal(MP006_PATHS.transcription('spc_a/b'), '/v1/speech/transcriptions/spc_a%2Fb')
  assert.equal(MP006_PATHS.analyses, '/v1/speech/analyses')
  assert.equal(MP006_PATHS.analysis('spa_1'), '/v1/speech/analyses/spa_1')
  assert.equal(MP006_PATHS.analysisCancel('spa_1'), '/v1/speech/analyses/spa_1/cancel')
  assert.equal(MP006_PATHS.analysis('spa_a/b'), '/v1/speech/analyses/spa_a%2Fb')
  assert.equal(MP006_PATHS.syntheses, '/v1/speech/syntheses')
  assert.equal(MP006_PATHS.synthesis('syn_1'), '/v1/speech/syntheses/syn_1')
  assert.equal(MP006_PATHS.synthesis('syn_a/b'), '/v1/speech/syntheses/syn_a%2Fb')
})

function validSubmit(): Record<string, unknown> & {
  source: { readGrant: Record<string, unknown> }
  model: Record<string, unknown>
} {
  return {
    idempotencyKey: 'speech-1',
    source: {
      readGrant: {
        url: 'https://storage.synthetic.test/source.wav',
        expiresAt: '2026-12-24T10:05:00.000Z',
        sha256: sha,
        byteSize: 32078,
        objectVersion: 'src-1',
      },
    },
    model: {
      purpose: 'speech.transcribe',
      profileKey: 'transcription-default',
      parameters: { language_hints: ['zh'] },
    },
  }
}

test('MP-006 本地提交解析接受合法来源、限环回本地 HTTP 与规范化选项', () => {
  const valid = validSubmit()
  assert.deepEqual(parseSpeechSubmitBody(valid), valid)
  const local = {
    ...valid,
    source: {
      readGrant: { ...valid.source.readGrant, url: 'http://127.0.0.1:9000/source.wav' },
    },
    normalization: { sampleRate: 16000, channels: 2 },
  }
  assert.deepEqual(parseSpeechSubmitBody(local), local)
  assert.deepEqual(parseSpeechSubmitBody({ ...valid, normalization: {} }), {
    ...valid,
    normalization: {},
  })
})

test('MP-006 本地提交解析拒绝身份、凭据、非法来源与规范化字段', () => {
  const valid = validSubmit()
  const grant = valid.source.readGrant
  const variants: unknown[] = [
    null,
    [],
    {},
    { ...valid, context: {} },
    { ...valid, contractVersion: '0.1.0' },
    { ...valid, actorId: 'spoofed' },
    { ...valid, namespace: 'spoofed' },
    { ...valid, secret: 'synthetic-secret' },
    { ...valid, idempotencyKey: 'bad key' },
    { ...valid, idempotencyKey: 'x'.repeat(129) },
    { ...valid, source: { readGrant: { ...grant, url: 'http://storage.synthetic.test/source.wav' } } },
    { ...valid, source: { readGrant: { ...grant, url: 'ftp://storage.synthetic.test/source.wav' } } },
    { ...valid, source: { readGrant: { ...grant, url: 'https://u:p@storage.synthetic.test/source.wav' } } },
    { ...valid, source: { readGrant: { ...grant, url: 'https://storage.synthetic.test/x.wav#frag' } } },
    { ...valid, source: { readGrant: { ...grant, sha256: 'A'.repeat(64) } } },
    { ...valid, source: { readGrant: { ...grant, byteSize: 0 } } },
    { ...valid, source: { readGrant: { ...grant, byteSize: 1.5 } } },
    { ...valid, source: { readGrant: { ...grant, expiresAt: 'not-a-date' } } },
    { ...valid, source: { readGrant: { ...grant, extra: true } } },
    { ...valid, source: { ...valid.source, extra: true } },
    { ...valid, normalization: null },
    { ...valid, normalization: [] },
    { ...valid, normalization: { sampleRate: 7999 } },
    { ...valid, normalization: { sampleRate: 96001 } },
    { ...valid, normalization: { channels: 3 } },
    { ...valid, normalization: { format: 'mp3' } },
    { ...valid, source: null },
  ]
  for (const body of variants) {
    assert.equal(parseSpeechSubmitBody(body), undefined, JSON.stringify(body))
  }
})

test('MP-006 本地提交解析拒绝非法模型与编号，仅接受空取消体', () => {
  const valid = validSubmit()
  const model = valid.model
  const variants: unknown[] = [
    { ...valid, model: { ...model, purpose: '1speech' } },
    { ...valid, model: { ...model, purpose: 'a'.repeat(65) } },
    { ...valid, model: { ...model, profileKey: 'bad key' } },
    { ...valid, model: { ...model, parameters: [] } },
    { ...valid, model: { ...model, parameters: null } },
    { ...valid, model: { ...model, parameters: { bad: undefined } } },
    { ...valid, model: { ...model, secret: 'synthetic-secret' } },
    { ...valid, model: { ...model, extra: true } },
    { ...valid, model: null },
    { idempotencyKey: 'speech-1', source: valid.source },
  ]
  for (const body of variants) {
    assert.equal(parseSpeechSubmitBody(body), undefined, JSON.stringify(body))
  }
  assert.equal(
    parseTranscriptionId('spc_00000000-0000-4000-8000-000000000001'),
    'spc_00000000-0000-4000-8000-000000000001',
  )
  for (const value of ['', 'spc_', 'inv_1', 'spc_bad id', 'spc_bad/id', `spc_${'x'.repeat(125)}`, 9]) {
    assert.equal(parseTranscriptionId(value), undefined, String(value))
  }
  assert.equal(isEmptySpeechActionBody(undefined), true)
  assert.equal(isEmptySpeechActionBody({}), true)
  assert.equal(isEmptySpeechActionBody({ reason: 'tamper' }), false)
  assert.equal(isEmptySpeechActionBody([]), false)
  assert.equal(isEmptySpeechActionBody(null), false)
  assert.equal(platformTraceId('trace-speech-1234'), 'trace-speech-1234')
  assert.match(platformTraceId('bad trace'), /^[0-9a-f-]{36}$/u)
})

test('MP-006 转写、分析、合成只认平台用量标识或明确的空值', () => {
  for (const [fixture, envelope, parse] of [
    [validTranscription, responseWith, parseTranscriptionResponse],
    [validAnalysis, analysisResponseWith, parseAnalysisResponse],
    [validSynthesis, synthesisResponseWith, parseSynthesisResponse],
  ] as const) {
    const view = fixture()
    for (const usageId of [null, 'usage_a-1', 'usage_' + 'a'.repeat(122)]) {
      assert.equal(parse(envelope({ ...view, usageId }))?.usageId, usageId)
    }
    for (const usageId of [undefined, 'usage_', 'usage_a/b', 'inv_a', 'usage_' + 'a'.repeat(123)]) {
      assert.equal(parse(envelope({ ...view, usageId })), undefined)
    }
  }
})

test('MP-006 响应解析保留重复台词、缺口与空位置并剥离额外字段', () => {
  const base = validTranscription()
  const parsed = parseTranscriptionResponse(responseWith(base))
  assert.ok(parsed)
  const timeline = parsed.timeline
  assert.ok(timeline)
  assert.deepEqual(
    timeline.sentences.map((sentence) => sentence.text),
    ['今天天氣很好，', '今天天氣很好，'],
  )
  assert.equal(timeline.repeatedLinesPreserved, true)
  assert.equal(timeline.gapCount, 1)
  assert.equal(timeline.timingGaps[0]?.reason, 'missing_word_timing')
  const missing = timeline.sentences[1]?.words[1]
  assert.ok(missing)
  assert.equal(missing.beginMs, null)
  assert.equal(missing.endMs, null)
  assert.equal(missing.timingGap, true)
  assert.equal(missing.confidence, null)
  const extra = parseTranscriptionResponse(
    responseWith({
      ...base,
      secret: 'synthetic-secret-leak',
      sourceUrl: 'http://127.0.0.1:9/source.wav',
    }),
  )
  assert.ok(extra)
  assert.ok(!JSON.stringify(extra).includes('synthetic-secret'))
  assert.ok(!JSON.stringify(extra).includes('http://127.0.0.1:9'))
})

test('MP-006 响应解析处理待处理与失败状态并拒绝非法时间轴字段', () => {
  const base = validTranscription()
  const pending = parseTranscriptionResponse(
    responseWith({
      ...base,
      status: 'transcribing',
      timeline: null,
      normalizedAudio: null,
      normalizationExecutionId: null,
      modelInvocationId: null,
      completedAt: null,
    }),
  )
  assert.ok(pending)
  assert.equal(pending.status, 'transcribing')
  assert.equal(pending.timeline, null)
  const failed = parseTranscriptionResponse(
    responseWith({
      ...base,
      status: 'failed',
      timeline: null,
      normalizedAudio: null,
      error: { code: 'MODEL_PROVIDER_ERROR', retryable: false },
    }),
  )
  assert.ok(failed)
  assert.deepEqual(failed.error, { code: 'MODEL_PROVIDER_ERROR', retryable: false })
  const timelineBase = base.timeline as Record<string, unknown>
  const invalidVariants: unknown[] = [
    { ...responseWith(base), contractVersion: '0.2.0' },
    { ...responseWith(base), traceId: 'bad trace' },
    responseWith({ ...base, status: 'queued' }),
    responseWith({ ...base, transcriptionId: 'bad' }),
    responseWith({ ...base, source: { ...(base.source as object), sha256: 'A'.repeat(64) } }),
    responseWith({ ...base, timeline: { ...timelineBase, repeatedLinesPreserved: false } }),
    responseWith({ ...base, timeline: { ...timelineBase, schemaVersion: '2.0' } }),
    responseWith({
      ...base,
      timeline: {
        ...timelineBase,
        timingGaps: [{ sentenceIndex: 0, wordIndex: null, reason: 'guessed', text: 'x' }],
      },
    }),
  ]
  for (const payload of invalidVariants) {
    assert.equal(parseTranscriptionResponse(payload), undefined, JSON.stringify(payload))
  }
})

test('MP-006 响应解析拒绝超出范围的置信度', () => {
  const base = validTranscription()
  const timelineBase = base.timeline as {
    sentences: { words: Record<string, unknown>[] }[]
  }
  const sentences = timelineBase.sentences.map((sentence, index) =>
    index === 0
      ? {
          ...sentence,
          words: sentence.words.map((word, wordIndex) =>
            wordIndex === 0 ? { ...word, confidence: 1.2 } : word,
          ),
        }
      : sentence,
  )
  const invalid = parseTranscriptionResponse(
    responseWith({
      ...base,
      timeline: { ...(base.timeline as Record<string, unknown>), sentences },
    }),
  )
  assert.equal(invalid, undefined)
})
