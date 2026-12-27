import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mergeSpeechModelParameters } from '../src/jm/transcription-policy.ts'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { readTranscription, transcribe, transcriptionOf } from './support/jm-004-http-support.mts'
import { setupTranscriptionBase, type TranscriptionBase } from './support/jm-004-transcription-happy.mts'
import { apiContext } from './support/jm-010-generation-api-checks.mts'
import { isRecord } from './support/mp-005-simulator-shared.mts'
import type { SimParameterField } from './support/mp-005-simulator-types.mts'

type ProfileOptions = {
  label?: string
  provider?: 'mock' | 'bailian'
  capabilities?: string[]
}

type TranscriptionInput = {
  keywords?: string
  transcribeModel?: string
  modelParameters?: Record<string, string | number>
}

function record(value: unknown) {
  if (!isRecord(value)) throw new TypeError('缺少转写请求或响应对象')
  return value
}

async function startProfileTest(t: TestContext, label: string) {
  const env = await startApiHttpTestEnvironment({ batch: 'jm', label, models: true })
  t.after(() => env.stop())
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  return async (
    profileKey: string,
    parameters: Record<string, SimParameterField>,
    options: ProfileOptions = {},
  ) => {
    const base = await setupTranscriptionBase(
      apiContext(env),
      env.platform,
      simulator,
      options.label ?? profileKey,
    )
    const provider = options.provider ?? 'bailian'
    simulator.seedCredential(base.group.namespace, {
      alias: 'qa-asr',
      provider,
      mode: 'encrypted',
      secret: 'synthetic-asr',
    })
    simulator.seedProfile(base.group.namespace, {
      purpose: 'speech.transcribe',
      displayName: '合成语音转写',
      modelId: provider === 'mock' ? 'synthetic-asr' : 'qwen-audio-3.0-asr-flash',
      provider,
      credentialAlias: 'qa-asr',
      profileKey,
      capabilities: options.capabilities ?? ['speech.transcribe'],
      parameters,
    })
    return profileRequests(base, profileKey)
  }
}

function profileRequests(base: TranscriptionBase, profileKey: string) {
  const { requests } = base.simulator
  const start = requests.length
  const orders = () =>
    requests
      .slice(start)
      .filter((entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions')
  const submit = (input: TranscriptionInput) =>
    transcribe(base.ctx, base.group, base.project.id, base.task.id, { modelProfileKey: profileKey, ...input })
  return { base, profileKey, submit, orders }
}

type ProfileTest = ReturnType<typeof profileRequests>

function singleOrder(profile: ProfileTest) {
  const orders = profile.orders()
  assert.equal(orders.length, 1)
  return record(orders[0]?.body)
}

function assertInvalid(response: Awaited<ReturnType<typeof transcribe>>) {
  assert.equal(response.status, 400)
  assert.equal(record(response.body).code, 'JM_MODEL_PARAMETERS_INVALID')
}

async function assertAcceptedParameters(
  profile: ProfileTest,
  input: TranscriptionInput,
  expected: Record<string, unknown>,
) {
  const posted = transcriptionOf(await profile.submit(input), 202)
  assert.deepEqual(record(singleOrder(profile).model).parameters, expected)
  assert.deepEqual(posted.parameters, expected)
  return posted
}

function assertPostedModel(
  profile: ProfileTest,
  posted: ReturnType<typeof transcriptionOf>,
  expected: Record<string, unknown>,
) {
  assert.deepEqual(singleOrder(profile).model, {
    purpose: 'speech.transcribe',
    profileKey: profile.profileKey,
    parameters: expected,
  })
  assert.deepEqual(posted.parameters, expected)
}

const languageField = { type: 'string', required: false, default: 'zh' } as const
const boundedLanguage = { ...languageField, minLength: 2, maxLength: 16 }
const promptField = { type: 'string', required: false, maxLength: 1000 } as const

test('JM-004 仅声明语言的档案使用原音频和档案默认值，显式语言与默认语言各提交一次', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 文件转写')
  for (const language of ['zh', 'en']) {
    const profile = await setup(
      'bailian-file-transcription',
      { language: boundedLanguage },
      {
        label: 'qa-language-' + language,
        capabilities: ['audio.transcribe'],
      },
    )
    const { base, submit, profileKey } = profile
    const modelParameters: Record<string, string> = language === 'zh' ? {} : { language }
    assertInvalid(await submit({ modelParameters: { hints: '合成词，末字' } }))
    assertInvalid(await submit({ transcribeModel: 'small', keywords: '', modelParameters }))
    assertInvalid(await submit({ keywords: '合成词，末字', modelParameters }))
    assert.equal(profile.orders().length, 0)
    const posted = transcriptionOf(await submit({ modelParameters, keywords: ' ，;\r\n、； ' }), 202)
    const order = singleOrder(profile)
    const grant = record(record(order.source).readGrant)
    assert.equal(grant.sha256, base.benchmark.sha256)
    assert.equal(grant.byteSize, base.benchmark.byteSize)
    assert.equal(posted.keywords, '')
    assert.deepEqual(posted.parameters, { language })
    assert.deepEqual(order.model, { purpose: 'speech.transcribe', profileKey, parameters: { language } })
  }
})

test('JM-004 声明 hints 或 prompt 的档案把热词映射到模拟中台请求', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 热词映射')
  const cases = [
    {
      profileKey: 'qa-hints',
      field: 'hints',
      expected: '可能出现的词语：合成词，末字',
    },
    {
      profileKey: 'qa-prompt',
      field: 'prompt',
      expected: '大家好，今天和大家聊一聊。可能出现的词语：合成词，末字。',
    },
  ]
  for (const item of cases) {
    const profile = await setup(item.profileKey, { language: boundedLanguage, [item.field]: promptField })
    const posted = await assertAcceptedParameters(
      profile,
      { keywords: '合成词, 末字；合成词' },
      {
        language: 'zh',
        [item.field]: item.expected,
      },
    )
    assert.equal(posted.keywords, '合成词，末字')
  }
})

test('JM-004 hints/prompt 映射超过平台单条 400 码点前拒绝，不提交给平台', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 提示上限')
  const atBoundary = '𠀀'.repeat(207) + '词'.repeat(185)
  const cases = [
    {
      profileKey: 'qa-hints-limit',
      field: 'hints',
      acceptedKeywords: atBoundary,
      rejectedKeywords: atBoundary + '词',
      expected: `可能出现的词语：${atBoundary}`,
    },
    {
      profileKey: 'qa-prompt-limit',
      field: 'prompt',
      acceptedKeywords: '词'.repeat(378),
      rejectedKeywords: '词'.repeat(379),
      expected: `大家好，今天和大家聊一聊。可能出现的词语：${'词'.repeat(378)}。`,
    },
  ]
  for (const item of cases) {
    const profile = await setup(item.profileKey, { language: languageField, [item.field]: promptField })
    const modelParameters = { language: 'zh' }
    const rejected = await profile.submit({ keywords: item.rejectedKeywords, modelParameters })
    assertInvalid(rejected)
    assert.match(rejected.text, /400 码点/u)
    assert.equal(profile.orders().length, 0)
    await assertAcceptedParameters(
      profile,
      { keywords: item.acceptedKeywords, modelParameters },
      {
        language: 'zh',
        [item.field]: item.expected,
      },
    )
    assert.equal(Array.from(item.expected).length, 400)
  }
})

test('JM-004 mock 供应商仅允许 small，空热词时忽略客户端自填 hints', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 模式与提示')
  const profile = await setup(
    'qa-small-only',
    {
      language: languageField,
      transcribeModel: { type: 'enum', required: false, enum: ['small'] },
      hints: promptField,
    },
    { label: 'qa-mode-hints', provider: 'mock' },
  )
  const modelParameters = { language: 'zh', hints: '客户端自填提示' }
  assertInvalid(await profile.submit({ modelParameters }))
  assert.equal(profile.orders().length, 0)
  const posted = await assertAcceptedParameters(
    profile,
    {
      transcribeModel: 'small',
      keywords: '',
      modelParameters,
    },
    { language: 'zh', transcribeModel: 'small' },
  )
  assert.equal(posted.keywords, '')
  assert.equal(posted.transcribeModel, 'small')
})

test('JM-004 默认提示空白时拒绝送单，双通道按规范化后的扩展汉字提交', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 双提示')
  const profile = await setup('qa-dual', {
    hints: { type: 'string', required: false, default: '  ' },
    prompt: { type: 'string', required: false },
    language: languageField,
  })
  const { base } = profile
  const submit = (keywords: string) =>
    profile.submit({
      keywords,
      modelParameters: { hints: '客户端提示', prompt: '客户端提示' },
    })
  assertInvalid(await submit(''))
  assert.equal(profile.orders().length, 0)
  for (const keywords of ['𠀀'.repeat(186), '𠀀'.repeat(376) + '；末，末']) {
    const overflow = await submit(keywords)
    assertInvalid(overflow)
    assert.match(overflow.text, /合计.*400 码点/u)
  }
  assert.equal(profile.orders().length, 0)
  const state = await readTranscription(base.ctx, base.group, base.project.id, base.task.id)
  assert.equal(state.transcription, null)
  const usage = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/jm/usage/summary`,
    { cookie: base.group.account.cookie },
  )
  assert.equal(usage.status, 200)
  assert.deepEqual(record(usage.body).reservations, [])
  const term = '𠀀'.repeat(183)
  const posted = transcriptionOf(await submit(term + '；末，末'), 202)
  const expected = {
    hints: `可能出现的词语：${term}，末`,
    prompt: `大家好，今天和大家聊一聊。可能出现的词语：${term}，末。`,
    language: 'zh',
  }
  assertPostedModel(profile, posted, expected)
  assert.equal(posted.keywords, term + '，末')
})

test('JM-004 百炼显式权重和独立热词随中文原提示送单，缺权重时拒绝', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 独立热词')
  const profile = await setup('qa-vocabulary', {
    language: { type: 'string', required: false },
    prompt: { type: 'string', required: false },
    keywords: { type: 'string', required: false },
    hotwordWeight: { type: 'integer', required: false },
  })
  const submit = (modelParameters: Record<string, number>) =>
    profile.submit({ keywords: '合成词,末字、合成词', modelParameters })
  for (const weight of [undefined, 6]) {
    const result = await submit(weight === undefined ? {} : { hotwordWeight: weight })
    assertInvalid(result)
  }
  assert.equal(profile.orders().length, 0)
  const posted = transcriptionOf(await submit({ hotwordWeight: 3 }), 202)
  const expected = {
    language: 'zh',
    prompt: '大家好，今天和大家聊一聊。可能出现的词语：合成词，末字。',
    keywords: '合成词，末字',
    hotwordWeight: 3,
  }
  assertPostedModel(profile, posted, expected)
})

test('JM-004 百炼全部提示字段合计 400 码点，401 码点拒绝且规范请求指纹固定', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 百炼全字段')
  const profile = await setup('qa-all-fields', {
    language_hints: { type: 'string', required: false },
    hints: promptField,
    input_text: promptField,
    inputText: promptField,
    prompt: promptField,
    keywords: { type: 'string', required: false },
    hotwordWeight: { type: 'integer', required: false },
  })
  const normalizedKeywords = '热词，𠀀'
  const hints = `可能出现的词语：${normalizedKeywords}`
  const prompt = `大家好，今天和大家聊一聊。可能出现的词语：${normalizedKeywords}。`
  const input_text = '输入𠀀'.repeat(4)
  const inputText = '提'.repeat(
    400 - Array.from(hints).length - Array.from(prompt).length - Array.from(input_text).length,
  )
  const expected = {
    language_hints: 'zh',
    hints,
    input_text,
    inputText,
    prompt,
    keywords: normalizedKeywords,
    hotwordWeight: 3,
  }
  assert.equal(Array.from(hints + input_text + inputText + prompt).length, 400)
  const submit = (text: string) =>
    profile.submit({
      keywords: '热词,𠀀',
      modelParameters: { input_text, inputText: text, hotwordWeight: 3 },
    })
  const overflow = await submit(inputText + '𠀀')
  assertInvalid(overflow)
  assert.match(overflow.text, /百炼转写提示合计 401 码点/u)
  assert.equal(profile.orders().length, 0)
  const posted = transcriptionOf(await submit(inputText), 202)
  const order = singleOrder(profile)
  assertPostedModel(profile, posted, expected)
  assert.equal(order.contractVersion, '0.5.0')
  assert.equal(requestFingerprint(order), 'c0ed4bce03e613e5c919d5ac1939a9cea7cdc3189afed2cfc6ed302d6a53d1bd')
})

test('JM-004 百炼超级热词按 50 词及中英文单词长度上限校验', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 热词单词上限')
  const fifty = Array.from({ length: 50 }, (_, index) => `w${index}`).join(',')
  const fiftyOne = Array.from({ length: 51 }, (_, index) => `w${index}`).join(',')
  const cases = [
    { label: 'super-50', keywords: fifty, weight: 50, accepted: true },
    { label: 'super-51', keywords: fiftyOne, weight: 50, accepted: false },
    { label: 'zh-15', keywords: '𠀀'.repeat(15), weight: 50, accepted: true },
    { label: 'zh-16', keywords: '𠀀'.repeat(16), weight: 3, accepted: false },
    { label: 'ascii-7', keywords: 'a b c d e f g', weight: 50, accepted: true },
    { label: 'ascii-8', keywords: 'a b c d e f g h', weight: 3, accepted: false },
  ] as const
  for (const item of cases) {
    const profile = await setup(`qa-hotword-${item.label}`, {
      keywords: { type: 'string', required: false },
      hotwordWeight: { type: 'integer', required: false },
    })
    const response = await profile.submit({
      keywords: item.keywords,
      modelParameters: { hotwordWeight: item.weight },
    })
    if (!item.accepted) {
      assertInvalid(response)
      assert.equal(profile.orders().length, 0)
      continue
    }
    const posted = transcriptionOf(response, 202)
    const expectedKeywords = item.keywords.replaceAll(',', '，')
    assert.deepEqual(posted.parameters, {
      keywords: expectedKeywords,
      hotwordWeight: item.weight,
    })
    assert.deepEqual(singleOrder(profile).model, {
      purpose: 'speech.transcribe',
      profileKey: profile.profileKey,
      parameters: { keywords: expectedKeywords, hotwordWeight: item.weight },
    })
  }
})

test('百炼语言别名缺省沿用中文，指定语言、档案默认和通用语音保持各自配置', () => {
  const options = { transcribeModel: 'medium', keywords: '', provider: 'bailian' } as const
  for (const name of ['language', 'languageHints', 'language_hints']) {
    const field = { type: 'string', required: false } as const
    const fields = { [name]: field }
    assert.deepEqual(mergeSpeechModelParameters(fields, {}, options), { ok: true, value: { [name]: 'zh' } })
    assert.deepEqual(mergeSpeechModelParameters(fields, { [name]: 'en' }, options), {
      ok: true,
      value: { [name]: 'en' },
    })
    assert.deepEqual(mergeSpeechModelParameters({ [name]: { ...field, default: 'ja' } }, {}, options), {
      ok: true,
      value: { [name]: 'ja' },
    })
    assert.deepEqual(mergeSpeechModelParameters(fields, {}, { ...options, provider: 'mock' }), {
      ok: true,
      value: {},
    })
  }
})

test('百炼累计两个提示别名及默认值，通用档案不合计', () => {
  const text = { type: 'string', required: false } as const
  const fields = { hints: text, prompt: text, input_text: { ...text, default: '000' }, inputText: text }
  const options = { provider: 'bailian', keywords: '𠀀'.repeat(183), transcribeModel: 'medium' } as const
  const check = (inputText: string) => mergeSpeechModelParameters(fields, { inputText }, options)
  assert.equal(check('末').ok, true)
  const over = check('末字')
  assert.ok(!over.ok)
  assert.match(over.message, /合计 401 码点，最多 400 码点/u)
  assert.equal(check(' ').ok, false)
  const generic = { ...options, provider: 'http' }
  assert.ok(mergeSpeechModelParameters(fields, { inputText: '末字' }, generic).ok)
  const empty = mergeSpeechModelParameters({ hints: text }, {}, { ...options, keywords: '' })
  assert.deepEqual(empty, { ok: true, value: {} })
})

function requestFingerprint(order: Record<string, unknown>) {
  const source = record(order.source)
  const readGrant = record(source.readGrant)
  const normalized = {
    contractVersion: order.contractVersion,
    model: order.model,
    source: {
      readGrant: {
        objectVersion: '<benchmark-version>',
        sha256: readGrant.sha256,
        byteSize: readGrant.byteSize,
      },
    },
  }
  return createHash('sha256').update(stableJson(normalized), 'utf8').digest('hex')
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']'
  if (!isRecord(value)) return JSON.stringify(value)
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + stableJson(value[key]))
      .join(',') +
    '}'
  )
}
