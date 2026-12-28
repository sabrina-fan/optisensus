import assert from 'node:assert/strict'
import { canvasBase, canvasDoc } from './support/canvas-assistant-http.mts'
import {
  GET_NODE_TOOL,
  NO_GRANT_SYSTEM,
  createIcCanvas,
  createIcGrant,
  runBody,
} from './support/qa-ai-egress-matrix.mts'
import { assertMetering, assertRedacted, expectVendorCall } from './qa-ic-ai-runtime-assertions.mts'
import type { ApiResponse, QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { plainReply, type JsonRecord } from './qa-ic-ai-runtime-types.mts'

type IntentPrompt = {
  readonly key: string
  readonly content: string
  readonly check: (prompt: string) => void
}

function route(key: string, content: string, ...sections: string[]): IntentPrompt {
  return {
    key,
    content,
    check(prompt) {
      const headers = prompt.matchAll(
        /^【(剧情与剧本 Skill|图片创作|角色设定|分镜画面|视频创作|单镜头|多镜头|视频续写|视频编辑|声音创作|画布整理)[】｜]/gmu,
      )
      assert.deepEqual(
        Array.from(headers, (match) => match[1]),
        sections,
        content,
      )
    },
  }
}

const PROMPTS: IntentPrompt[] = [
  route('character-reference', '生成一张角色参考图', '图片创作', '角色设定'),
  route('scene-reference', '场景参考', '剧情与剧本 Skill'),
  route('scene-image', '场景图', '剧情与剧本 Skill', '图片创作'),
  route('organize', '整理画布', '剧情与剧本 Skill', '画布整理'),
  route('audio-only', '生成音频'),
  route('motion-subject', '让路人避让动起来', '剧情与剧本 Skill', '视频创作', '单镜头'),
  route('motion-break', '让画面\r动起来', '剧情与剧本 Skill'),
  route('audio-narration', '生成旁白', '剧情与剧本 Skill', '声音创作'),
  route('upper-board', '生成视频 STORYBOARD', '视频创作', '单镜头'),
  route('lower-board', '生成视频 storyboard', '分镜画面', '视频创作', '多镜头'),
  route('video-order', '生成视频，续写，调色，镜头序列', '视频创作', '视频续写', '视频编辑', '多镜头'),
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

async function verifySelection(runtime: QaAiRuntime) {
  const document = canvasDoc()
  document.nodes[0]!.title = 'STORYBOARD 甲'
  document.nodes[0]!.metadata.content = '动起来'
  document.nodes[1]!.title = '未授权的朗读指令'
  const created = await runtime.client.request(canvasBase(runtime.group), {
    method: 'POST',
    cookie: runtime.group.account.cookie,
    body: { name: '合成选区意图', document },
  })
  assert.equal(created.status, 201, created.text)
  const { canvas } = created.body as { canvas: { id: string } }
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvas.id)
  const before = await runtime.summary()
  const cases = [
    { ids: ['text-1'], entry: route('selected-title', '生成视频', '视频创作', '多镜头') },
    { ids: [], entry: route('unselected-title', '生成视频', '视频创作', '单镜头') },
    { ids: ['text-1'], entry: route('joined-context', '让', '剧情与剧本 Skill', '视频创作', '多镜头') },
  ]
  for (const { ids, entry } of cases) {
    const start = runtime.vendor.calls.length
    runtime.vendor.script(plainReply('合成回复'))
    const response = await runtime.runAssistant(canvas.id, {
      ...runBody(runtime.profileKey, entry.content),
      grantId,
      selectedNodeIds: ids,
      idempotencyKey: 'qa-ic-ai-intent-' + entry.key,
    })
    assert.equal(response.status, 200, response.text)
    assertRedacted(runtime, [response], entry.key)
    assert.equal(runtime.vendor.calls.length - start, 1)
    const call = runtime.vendor.calls[start]
    expectVendorCall(runtime, call, entry.key)
    assert.deepEqual(call!.body!.tools, [{ type: 'function', function: GET_NODE_TOOL }])
    const messages = call!.body!.messages as { role: string; content: string }[]
    assert.equal(messages[0]?.role, 'system')
    assert.doesNotMatch(JSON.stringify(messages), /未授权的朗读指令/u)
    entry.check(messages[0]!.content)
  }
  await assertMetering(runtime, before, await runtime.summary(), cases.length)
  return cases.map(({ entry }) => entry.key)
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
  diagnostic(JSON.stringify({ selection: await verifySelection(runtime) }))
}
