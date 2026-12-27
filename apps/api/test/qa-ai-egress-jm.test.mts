import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transcribe } from './support/jm-004-http-support.mts'
import { setupTranscriptionBase } from './support/jm-004-transcription-happy.mts'
import type { ApiResponse } from './support/identity-http-client.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import {
  assertJmParameters,
  assertSuiteReceiptsRedacted,
  expectContext,
  expectStatus,
  oneRequest,
  record,
  requestsSince,
  startEgressSuite,
  type EgressSuite,
} from './support/qa-ai-egress-matrix.mts'

const JM_CASES = [
  {
    label: 'JM language 别名',
    profileKey: 'qa-ai-jm-language',
    fields: {
      language: { type: 'string' as const, required: false },
      transcribeModel: { type: 'string' as const, required: false },
      hints: { type: 'string' as const, required: false },
      keywords: { type: 'string' as const, required: false },
      hotwordWeight: { type: 'integer' as const, required: false },
    },
    modelParameters: { language: 'en', hints: '会被规范化', hotwordWeight: 2 },
    expected: {
      language: 'en',
      transcribeModel: 'small',
      hints: '可能出现的词语：合成词，末字',
      keywords: '合成词，末字',
      hotwordWeight: 2,
    },
  },
  {
    label: 'JM language_hints 全字段',
    profileKey: 'qa-ai-jm-language-hints',
    fields: {
      language_hints: { type: 'string' as const, required: false },
      transcribeModel: { type: 'string' as const, required: false },
      hints: { type: 'string' as const, required: false },
      input_text: { type: 'string' as const, required: false },
      inputText: { type: 'string' as const, required: false },
      prompt: { type: 'string' as const, required: false },
      keywords: { type: 'string' as const, required: false },
      hotwordWeight: { type: 'integer' as const, required: false },
    },
    modelParameters: { input_text: '输入𠀀', inputText: '提示原文', hotwordWeight: 3 },
    expected: {
      language_hints: 'zh',
      transcribeModel: 'small',
      hints: '可能出现的词语：合成词，末字',
      input_text: '输入𠀀',
      inputText: '提示原文',
      prompt: '大家好，今天和大家聊一聊。可能出现的词语：合成词，末字。',
      keywords: '合成词，末字',
      hotwordWeight: 3,
    },
  },
  {
    label: 'JM languageHints 显式值',
    profileKey: 'qa-ai-jm-language-upper',
    fields: {
      languageHints: { type: 'string' as const, required: false },
      transcribeModel: { type: 'string' as const, required: false },
      keywords: { type: 'string' as const, required: false },
      hotwordWeight: { type: 'integer' as const, required: false },
    },
    modelParameters: { languageHints: 'yue', hotwordWeight: 1 },
    expected: {
      languageHints: 'yue',
      transcribeModel: 'small',
      keywords: '合成词，末字',
      hotwordWeight: 1,
    },
  },
] as const

function assertJmCaseResponse(item: (typeof JM_CASES)[number], response: ApiResponse): void {
  expectStatus(response, 202, item.label)
  const body = record(response.body, `${item.label} 响应`)
  assert.equal(body.status, 'ok')
  const transcription = record(body.transcription, `${item.label} transcription`)
  assert.equal(transcription.profileKey, item.profileKey)
  assert.equal(transcription.transcribeModel, 'small')
  assert.equal(transcription.keywords, '合成词，末字')
  assertJmParameters(record(transcription.parameters, `${item.label} 回执参数`), item.expected, item.label)
}

function assertJmTranscriptionRequest(
  suite: EgressSuite,
  base: Awaited<ReturnType<typeof setupTranscriptionBase>>,
  item: (typeof JM_CASES)[number],
  request: ReturnType<typeof oneRequest>,
): void {
  assert.deepEqual(Object.keys(request).sort(), [
    'context',
    'contractVersion',
    'idempotencyKey',
    'model',
    'source',
  ])
  assert.equal(request.contractVersion, '0.5.0')
  expectContext(request.context, base.group, item.label)
  assert.match(String(request.idempotencyKey), /^jm-/u)
  assert.deepEqual(request.model, {
    purpose: 'speech.transcribe',
    profileKey: item.profileKey,
    parameters: item.expected,
  })
  const source = record(request.source, `${item.label} source`)
  assert.deepEqual(Object.keys(source), ['readGrant'])
  const grant = record(source.readGrant, `${item.label} readGrant`)
  assert.deepEqual(Object.keys(grant).sort(), ['byteSize', 'expiresAt', 'objectVersion', 'sha256', 'url'])
  assert.equal(grant.sha256, base.benchmark.sha256)
  assert.equal(grant.byteSize, base.benchmark.byteSize)
  assert.equal(typeof grant.objectVersion, 'string')
  assert.ok((grant.objectVersion as string).length > 0, `${item.label} 缺少对象版本`)
  assert.ok(
    String(grant.url).startsWith(suite.env.platform.url + '/'),
    `${item.label} 临时读授权地址来源不符`,
  )
  assert.ok(Number.isFinite(Date.parse(String(grant.expiresAt))), `${item.label} 授权过期时间无效`)
}

async function verifyJmCase(suite: EgressSuite, item: (typeof JM_CASES)[number]): Promise<void> {
  const alias = `${item.profileKey}-secret`
  const base = await setupTranscriptionBase(suite.ctx, suite.env.platform, suite.simulator, item.profileKey)
  suite.noteSensitive(base.group.namespace, alias)
  seedLProfile(suite.simulator, base.group.namespace, {
    profileKey: item.profileKey,
    modelId: 'vendor-qa-ai-asr-v1',
    purpose: 'speech.transcribe',
    provider: 'bailian',
    credentialAlias: alias,
    capabilities: ['speech.transcribe'],
    parameters: item.fields,
  })
  const start = suite.simulator.requests.length
  const response = await transcribe(suite.ctx, base.group, base.project.id, base.task.id, {
    modelProfileKey: item.profileKey,
    transcribeModel: 'small',
    keywords: '合成词, 末字；合成词',
    modelParameters: item.modelParameters,
  })
  suite.remember(`${item.label} 回执`, response)
  assertJmCaseResponse(item, response)
  const request = oneRequest(suite.simulator, start, 'POST', '/v1/speech/transcriptions', item.label)
  assertJmTranscriptionRequest(suite, base, item, request)
  const claims = requestsSince(suite.simulator, start, 'POST', '/v1/speech/transcriptions')[0]?.claims
  assert.equal(claims?.ownerNamespace, base.group.namespace)
  assert.equal(claims?.actorId, base.group.account.userId)
  assert.match(claims?.scope ?? '', /(?:^| )speech\.execute(?:$| )/u)
}

test('QA-AI JM 出口矩阵：转写字段归一、权限与脱敏回执', { timeout: 240_000 }, async (t) => {
  const suite = await startEgressSuite('QA-AI JM 离线出口矩阵')
  t.after(() => suite.cleanup())
  for (const item of JM_CASES) {
    await t.test(item.label, () => verifyJmCase(suite, item))
  }
  await t.test('脱敏回执：全部成功与拒单响应不含凭据、内部命名空间或签名地址', () =>
    assertSuiteReceiptsRedacted(suite),
  )
})
