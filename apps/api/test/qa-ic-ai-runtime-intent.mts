import assert from 'node:assert/strict'
import { NO_GRANT_SYSTEM, createIcCanvas, runBody } from './support/qa-ai-egress-matrix.mts'
import { assertMetering, assertRedacted, expectVendorCall } from './qa-ic-ai-runtime-assertions.mts'
import type { ApiResponse, QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { plainReply, type JsonRecord } from './qa-ic-ai-runtime-types.mts'

type IntentPrompt = {
  readonly key: string
  readonly content: string
  readonly check: (prompt: string) => void
}

const PROMPTS: IntentPrompt[] = [
  {
    key: 'neutral',
    content: '  你好\n',
    check: (prompt) => assert.equal(prompt, NO_GRANT_SYSTEM),
  },
  {
    key: 'script',
    content: '写一段剧本',
    check: (prompt) => assert.equal(prompt, NO_GRANT_SYSTEM),
  },
  {
    key: 'image',
    content: '生成一张图片',
    check: (prompt) => {
      assert.match(prompt, /【图片创作】.*构图/u)
      assert.doesNotMatch(prompt, /【剧情与剧本 Skill/u)
    },
  },
  {
    key: 'video',
    content: '生成视频',
    check: (prompt) => {
      assert.match(prompt, /【视频创作】.*时长/u)
      assert.match(prompt, /【单镜头】/u)
      assert.doesNotMatch(prompt, /【图片创作】|【剧情与剧本 Skill/u)
    },
  },
  {
    key: 'audio',
    content: '配音并朗读',
    check: (prompt) => {
      assert.match(prompt, /【声音创作】.*音色/u)
      assert.doesNotMatch(prompt, /【剧情与剧本 Skill/u)
    },
  },
  {
    key: 'board',
    content: '按照分镜拼图生成多镜头广告片，生成视频',
    check: (prompt) => {
      assert.match(
        prompt,
        /【剧情与剧本 Skill[\s\S]+【图片创作】[\s\S]+【分镜画面】[\s\S]+【视频创作】[\s\S]+【多镜头】/u,
      )
      assert.doesNotMatch(prompt, /【单镜头】/u)
    },
  },
]

function assertIntentCall(input: {
  readonly runtime: QaAiRuntime
  readonly call: Parameters<typeof expectVendorCall>[1]
  readonly entry: IntentPrompt
  readonly start: number
}): string {
  const { runtime, call, entry, start } = input
  assert.equal(runtime.vendor.calls.length - start, 1, `${entry.key} 应只发出一次供应商请求`)
  expectVendorCall(runtime, call, `意图 ${entry.key}`)
  const body = call!.body!
  assert.deepEqual(Object.keys(body).sort(), ['messages', 'model'])
  assert.equal(Object.hasOwn(body, 'tools'), false)
  assert.equal(Object.hasOwn(body, 'tool_choice'), false)
  assert.equal(Object.hasOwn(body, 'historyRange'), false)
  assert.equal(Object.hasOwn(body, 'toolHistory'), false)
  assert.ok(Array.isArray(body.messages) && body.messages.length === 2)
  const messages = body.messages as { role: string; content: string }[]
  assert.equal(messages[0]?.role, 'system')
  assert.equal(messages[1]?.role, 'user')
  assert.equal(messages[1]?.content, entry.content, '用户原文含空白与换行应逐字送达')
  assert.equal(typeof messages[0]?.content, 'string')
  entry.check(messages[0]!.content)
  return messages[0]!.content
}

async function runIntentPrompt(input: {
  readonly runtime: QaAiRuntime
  readonly canvasId: string
  readonly entry: IntentPrompt
  readonly index: number
  readonly responses: ApiResponse[]
  readonly observedPrompts: Map<string, string>
}): Promise<void> {
  const { runtime, canvasId, entry, index, responses, observedPrompts } = input
  const reply = `意图回应-${index + 1}`
  const callStart = runtime.vendor.calls.length
  runtime.vendor.script(plainReply(reply))
  const response = await runtime.runAssistant(canvasId, {
    ...runBody(runtime.profileKey, entry.content),
    idempotencyKey: 'qa-ic-ai-intent-' + entry.key,
    toolMode: 'native',
  })
  responses.push(response)
  assert.equal(response.status, 200, response.text)
  assert.equal((response.body as JsonRecord).reply, reply)
  const prompt = assertIntentCall({
    runtime,
    call: runtime.vendor.calls[callStart],
    entry,
    start: callStart,
  })
  observedPrompts.set(entry.key, prompt)
}

function assertPromptDifferences(observed: Map<string, string>): void {
  assert.notEqual(observed.get('script'), observed.get('image'))
  assert.notEqual(observed.get('image'), observed.get('video'))
  assert.notEqual(observed.get('video'), observed.get('audio'))
  assert.notEqual(observed.get('video'), observed.get('board'))
}

export async function runIntentScenario(
  runtime: QaAiRuntime,
  diagnostic: (line: string) => void,
): Promise<void> {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  const responses: ApiResponse[] = []
  const observedPrompts = new Map<string, string>()
  for (const [index, entry] of PROMPTS.entries()) {
    await runIntentPrompt({ runtime, canvasId, entry, index, responses, observedPrompts })
  }
  assertPromptDifferences(observedPrompts)
  const calls = runtime.vendor.calls.slice(callsBefore)
  assert.equal(calls.length, PROMPTS.length)
  const after = await runtime.summary()
  const added = await assertMetering(runtime, before, after, PROMPTS.length)
  assertRedacted(runtime, responses, '意图分流响应')
  diagnostic(
    JSON.stringify({
      prompts: PROMPTS.map((entry) => entry.key),
      supplierRequests: calls.length,
      reservations: added.length,
      measuredTokensPerCall: 6,
      totalMeasuredTokens: added.length * 6,
    }),
  )
}
