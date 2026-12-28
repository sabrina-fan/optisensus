import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { parseInvocationBody, parseStreamingInvocationBody } from '../src/mp-005-contract.ts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  assertApiError,
  invocationOf,
  submitBody,
  submitResultOf,
  type InvocationView,
  type SubmitBody,
} from './support/mp-005-test-support.mts'
import { invalidInputBody } from './support/permissions-http-flow.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string

const noteSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 1 },
    items: { type: 'array', items: { type: 'integer' }, minItems: 1 },
  },
  required: ['title', 'items'],
}

const toolSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', minLength: 1 },
    count: { type: 'integer', minimum: 1 },
  },
  required: ['title', 'count'],
}

const noteTools = [
  {
    name: 'record_note',
    description: '记录合成笔记',
    parameters: toolSchema,
  },
]

const STRUCTURED_USAGE = {
  inputTokens: 13,
  outputTokens: 5,
  totalTokens: 18,
  providerFeeMicros: 23,
}

const TOOLS_USAGE = {
  inputTokens: 17,
  outputTokens: 6,
  totalTokens: 23,
  providerFeeMicros: 31,
}

function submit(body: SubmitBody) {
  return harness.api(sc, '/invocations', { method: 'POST', body })
}

async function failedMode(
  key: string,
  profileKey: string,
  input: Record<string, unknown>,
  expectedCode: string,
): Promise<InvocationView> {
  const operationsBefore = harness.simulator.operations.length
  const body = submitBody(key, {
    profileKey,
    parameters: { prompt: '合成模式失败' },
    input,
  })
  const invocation = invocationOf(await submit(body), 202)
  assert.equal(invocation.status, 'failed')
  assert.equal(invocation.error?.code, expectedCode)
  assert.equal(invocation.error?.retryable, false)
  assert.equal(invocation.stream, null)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const operationsAfter = harness.simulator.operations.length
  const replay = submitResultOf(await submit(body), 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.invocation.invocationId, invocation.invocationId)
  assert.equal(replay.invocation.status, 'failed')
  assert.equal(harness.simulator.operations.length, operationsAfter)
  return invocation
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedLProfiles(harness.simulator, ns)
})

after(async () => {
  await harness.close()
})

test('MP-005 结构化结果按 JSON Schema 与对象模式校验并保留文本与用量', async () => {
  const schemaBody = submitBody('structured-1', {
    profileKey: 'structured-basic',
    parameters: { prompt: '结构化输出' },
    input: {
      responseFormat: { type: 'json_schema', name: 'note', schema: noteSchema },
      messages: [{ role: 'user', content: '合成结构化' }],
    },
  })
  const schemaInvocation = invocationOf(await submit(schemaBody), 202)
  assert.equal(schemaInvocation.status, 'succeeded')
  assert.equal(schemaInvocation.stream, null)
  assert.deepEqual(schemaInvocation.output, {
    text: JSON.stringify({ title: '合成标题', items: [1, 2] }),
    structured: { title: '合成标题', items: [1, 2] },
  })
  assert.deepEqual(schemaInvocation.usage, STRUCTURED_USAGE)
  assert.equal(schemaInvocation.error, null)
  const record = harness.simulator.requests.at(-1)
  assert.ok(record)
  assert.deepEqual((record.body as SubmitBody).input.responseFormat, schemaBody.input.responseFormat)
  const objectBody = submitBody('structured-2', {
    profileKey: 'structured-json',
    parameters: { prompt: '对象输出' },
    input: { responseFormat: { type: 'json_object' }, messages: [] },
  })
  const objectInvocation = invocationOf(await submit(objectBody), 202)
  assert.equal(objectInvocation.status, 'succeeded')
  assert.deepEqual(objectInvocation.output, {
    text: JSON.stringify({ summary: '合成摘要', tags: ['合成'] }),
    structured: { summary: '合成摘要', tags: ['合成'] },
  })
  assert.deepEqual(objectInvocation.usage, STRUCTURED_USAGE)
})

test('MP-005 结构化输出不合规或坏 JSON 保留阻断、原始文本与用量，不自动换模', async () => {
  const invalidSchema = await failedMode(
    'structured-invalid-1',
    'structured-invalid',
    {
      responseFormat: { type: 'json_schema', name: 'note', schema: noteSchema },
      messages: [],
    },
    'MODEL_STRUCTURED_OUTPUT_INVALID',
  )
  assert.equal(invalidSchema.profileKey, 'structured-invalid')
  assert.equal(invalidSchema.modelId, 'vendor-l-structured-invalid-v1')
  assert.deepEqual(invalidSchema.output, {
    text: JSON.stringify({ title: '', items: [] }),
  })
  assert.deepEqual(invalidSchema.usage, STRUCTURED_USAGE)
  const invalidObject = await failedMode(
    'structured-invalid-2',
    'structured-invalid',
    { responseFormat: { type: 'json_object' }, messages: [] },
    'MODEL_STRUCTURED_OUTPUT_INVALID',
  )
  assert.deepEqual(invalidObject.output, {
    text: JSON.stringify(['not-object']),
  })
  const badJson = await failedMode(
    'structured-badjson-1',
    'structured-badjson',
    { responseFormat: { type: 'json_object' }, messages: [] },
    'MODEL_STRUCTURED_OUTPUT_INVALID',
  )
  assert.deepEqual(badJson.output, { text: 'not-json' })
  assert.deepEqual(badJson.usage, STRUCTURED_USAGE)
  assert.equal(badJson.modelId, 'vendor-l-structured-badjson-v1')
})

test('MP-005 工具调用参数规范化并透传用量与声明', async () => {
  const body = submitBody('tools-1', {
    profileKey: 'tools-basic',
    parameters: { prompt: '调用工具' },
    input: { tools: noteTools, messages: [{ role: 'user', content: '合成工具' }] },
  })
  const invocation = invocationOf(await submit(body), 202)
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.stream, null)
  assert.equal(invocation.error, null)
  assert.deepEqual(invocation.output, {
    text: '调用工具',
    toolCalls: [
      {
        id: 'call-1',
        name: 'record_note',
        arguments: { title: '合成标题', count: 2 },
      },
    ],
  })
  assert.deepEqual(invocation.usage, TOOLS_USAGE)
  const record = harness.simulator.requests.at(-1)
  assert.ok(record)
  assert.deepEqual((record.body as SubmitBody).input.tools, noteTools)
})

test('MP-005 非法或未声明工具参数不产生可执行调用，重放不重复且不换模', async () => {
  const cases: readonly [string, string, string][] = [
    ['tools-invalid-1', 'tools-invalid', 'vendor-l-tools-invalid-v1'],
    ['tools-undeclared-1', 'tools-undeclared', 'vendor-l-tools-undeclared-v1'],
    ['tools-badjson-1', 'tools-badjson', 'vendor-l-tools-badjson-v1'],
  ]
  for (const [key, profileKey, modelId] of cases) {
    const invocation = await failedMode(
      key,
      profileKey,
      { tools: noteTools, messages: [] },
      'MODEL_TOOL_ARGUMENTS_INVALID',
    )
    assert.equal(invocation.profileKey, profileKey)
    assert.equal(invocation.modelId, modelId)
    assert.equal(invocation.configVersion, 1)
    assert.deepEqual(invocation.output, { text: '调用工具', toolCalls: [] })
    assert.deepEqual(invocation.usage, TOOLS_USAGE)
  }
})

test('MP-005 模式组合冲突与非法模式参数在中台入口被拒绝且不留调用', async () => {
  const operationsBefore = harness.simulator.operations.length
  const conflict = await submit(
    submitBody('mode-conflict-1', {
      profileKey: 'tools-basic',
      parameters: { prompt: '组合冲突' },
      input: { responseFormat: { type: 'json_object' }, tools: noteTools, messages: [] },
    }),
  )
  assert.equal(conflict.status, 400, conflict.text)
  assert.deepEqual(conflict.body, invalidInputBody)
  const streamConflict = await harness.api(sc, '/invocations/stream', {
    method: 'POST',
    body: submitBody('mode-conflict-2', {
      profileKey: 'stream-basic',
      parameters: { prompt: '流式工具冲突' },
      input: { stream: true, tools: noteTools, messages: [] },
    }),
  })
  assert.equal(streamConflict.status, 400, streamConflict.text)
  assert.deepEqual(streamConflict.body, invalidInputBody)
  assert.equal(harness.simulator.operations.length, operationsBefore)
  const badFormat = await submit(
    submitBody('mode-conflict-3', {
      profileKey: 'structured-basic',
      parameters: { prompt: '格式非法' },
      input: { responseFormat: { type: 'xml' }, messages: [] },
    }),
  )
  assert.equal(badFormat.status, 400, badFormat.text)
  assert.deepEqual(badFormat.body, invalidInputBody)
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 模式调用缺少必需参数与普通调用一致被拒绝', async () => {
  const requestsBefore = harness.simulator.requests.length
  const missing = await submit(
    submitBody('mode-param-1', {
      profileKey: 'structured-basic',
      parameters: {},
      input: { responseFormat: { type: 'json_object' }, messages: [] },
    }),
  )
  assertApiError(missing, 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法')
  assert.equal(harness.simulator.requests.length, requestsBefore + 1)
})

test('MP-SCHEMA 网关保留两种入口的模式和完整结构，拒绝伪造档案和错误标志', () => {
  const validInvocationBody = {
    purpose: 'text.chat',
    profileKey: 'chat',
    idempotencyKey: 'synthetic',
    parameters: {},
  }
  const schema = {
    type: 'object',
    properties: { title: { type: 'string' } },
    required: ['title'],
    additionalProperties: false,
  }
  const strict = { type: 'json_schema', strict: true, name: 'note', schema }
  for (const responseFormat of [strict, { ...strict, strict: false }, { type: 'prompt_json' }]) {
    const input = { prompt: '原文', responseFormat }
    const body = { ...validInvocationBody, input }
    const stream = { ...body, input: { ...input, stream: true } }
    assert.deepEqual(parseInvocationBody(body), body)
    assert.deepEqual(parseStreamingInvocationBody(stream), stream)
  }
  for (const input of [
    { chatModes: {} },
    { strict: true },
    { response_format: strict },
    { responseFormat: { ...strict, strict: 'true' } },
    { responseFormat: { ...strict, type: 'prompt_json' } },
    { responseFormat: strict, tools: [] },
  ]) {
    assert.equal(parseInvocationBody({ ...validInvocationBody, input }), undefined)
  }
})
