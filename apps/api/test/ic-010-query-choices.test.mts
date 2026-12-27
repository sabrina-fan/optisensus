import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import type { IncomingMessage } from 'node:http'
import { after, test } from 'node:test'
import {
  apiCall,
  assistantPath,
  createAssistantCanvas,
  createGrant,
  listChanges,
  runAssistant,
} from './support/canvas-assistant-http.mts'
import { runBody, startAssistantSuite } from './support/canvas-assistant-suite.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody, type InvocationView } from './support/mp-005-test-support.mts'

const suite = await startAssistantSuite()
const { harness: h } = suite
after(() => h.close())
const profileKey = 'canvas-chat'
const query = 'get_generation_config'
const choose = 'present_choices'
const question = '查可用语音设置后请我选音色和格式'
const questions = [
  { question: '音色', options: ['voice-a', 'voice-b'] },
  { question: '格式', options: ['wav', 'mp3'] },
]
const answer = 'voice-b\nwav'
const audio = {
  profileKey: 'choice-voice',
  modelId: 'local-speech',
  configVersion: 1,
  settings: { voice: { enum: questions[0]!.options }, format: { enum: questions[1]!.options } },
}
type Input = {
  messages: {
    role: string
    content: string
    toolCalls?: { name: string; id: string }[]
    toolCallId?: string
  }[]
  tools?: { name: string }[]
  responseFormat?: { type: string }
  historyRange?: { start: number; end: number }
}
function output(mode: string, reply: string, tool?: string, args: object = {}) {
  if (mode === 'native')
    return { text: reply, toolCalls: tool ? [{ id: 'call-' + tool, name: tool, arguments: args }] : [] }
  const structured = { reply, actions: tool ? [{ tool, arguments: args }] : [] }
  return { text: JSON.stringify(structured), ...(mode === 'structured-json' ? { structured } : {}) }
}

// overrideNext 在模拟器解析请求体前返回，旁录仅限本测试的回环送单端口。
function script(mode: string, seeds: InvocationView[]) {
  const port = Number(new URL(h.simulator.url).port)
  const events = channel('http.server.request.start')
  const bodies: Buffer[][] = []
  const outputs = [
    output(mode, '查询中', query),
    output(mode, '请选择', choose, { questions }),
    output(mode, '已记录'),
  ]
  function listen(event: unknown) {
    const { request } = event as { request: IncomingMessage }
    if (
      request.socket.localPort !== port ||
      request.method !== 'POST' ||
      request.url !== '/v1/models/invocations'
    )
      return
    const index = bodies.length
    const chunks: Buffer[] = []
    bodies.push(chunks)
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    const seed = seeds[index]
    if (seed)
      h.simulator.overrideNext(202, {
        contractVersion: SIM005_VERSION,
        traceId: 'trace-query-choice',
        replayed: false,
        invocation: { ...seed, status: 'succeeded', error: null, output: outputs[index] },
      })
  }
  events.subscribe(listen)
  return {
    close: () => events.unsubscribe(listen),
    inputs: () =>
      bodies.map((chunks) => {
        const body = JSON.parse(Buffer.concat(chunks).toString()) as { purpose: string; input: Input }
        assert.equal(body.purpose, 'text.generate')
        return body.input
      }),
  }
}

async function setup(toolMode: string) {
  const sc = await suite.next()
  seedLProfile(h.simulator, sc.group.namespace, {
    profileKey: audio.profileKey,
    modelId: audio.modelId,
    purpose: 'speech.synthesize',
    parameters: {
      voice: { type: 'enum', ...audio.settings.voice },
      format: { type: 'enum', ...audio.settings.format },
    },
  })
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, { allowedTools: [query, choose], allowedNodeIds: [] })
  const seeds: InvocationView[] = []
  for (const key of ['lookup', 'ask', 'reply']) {
    seeds.push(
      invocationOf(
        await h.api(sc, '/invocations', { method: 'POST', body: submitBody('seed-' + key, { profileKey }) }),
        202,
      ),
    )
  }
  const { modelId, configVersion } = seeds[0]!
  const run = (idempotencyKey: string, content: string, extra: object = {}) =>
    runAssistant(h, sc, id, {
      ...runBody(grant.id, profileKey, content),
      toolMode,
      idempotencyKey,
      turnScope: { mode: 'read' },
      ...extra,
    })
  const history = async (turnKey: string) => {
    const res = await apiCall(h, sc, assistantPath(sc.group, id, '/history'), {
      method: 'POST',
      body: { turnKey, grantId: grant.id, profileKey, modelId, configVersion, canvasVersion: 1, toolMode },
    })
    return { ...res, body: res.body as { questions?: unknown; turns: unknown[] } }
  }
  return {
    sc,
    id,
    history,
    run,
    ask: () => run('ask', question),
    answerOnce: (key = 'answer') => run(key, answer, { previousTurnKey: 'ask', choiceAnswers: [1, 0] }),
    wire: script(toolMode, seeds),
  }
}

function checkWire(mode: string, inputs: Input[]) {
  assert.equal(inputs.length, 3)
  const native = mode === 'native'
  for (const input of inputs) {
    assert.equal(input.responseFormat?.type, mode === 'structured-json' ? 'json_schema' : undefined)
    if (native) assert.deepEqual(input.tools?.map((t) => t.name).sort(), [query, choose])
    else assert.equal(input.tools, undefined)
  }
  checkAnswerHistory(native, inputs[2]!)
}

function checkAnswerHistory(native: boolean, { messages, historyRange }: Input) {
  const roles = native
    ? ['user', 'assistant', 'tool', 'assistant', 'tool']
    : ['user', 'assistant', 'user', 'assistant']
  assert.deepEqual(historyRange, { start: 1, end: 1 + roles.length })
  assert.deepEqual(
    messages.map((m) => m.role),
    ['system', ...roles, 'user'],
  )
  assert.match(messages[3]!.content, /choice-voice/u)
  const action = messages[4]!
  if (native) {
    assert.ok(messages[5]!.toolCallId)
    assert.equal(action.toolCalls?.[0]?.name, choose)
    assert.equal(messages[5]!.toolCallId, action.toolCalls?.[0]?.id)
  } else assert.match(action.content, /present_choices/u)
  assert.ok(messages.at(-1)!.content.startsWith(answer))
}

function checkQueryFeedback(native: boolean, step: Input['messages']) {
  assert.deepEqual(
    step.map((m) => m.role),
    ['system', 'user', 'assistant', native ? 'tool' : 'user'],
  )
  const feedback = step[3]!
  if (native) {
    assert.equal(step[2]!.toolCalls?.[0]?.name, query)
    assert.ok(feedback.toolCallId)
    assert.equal(feedback.toolCallId, step[2]!.toolCalls?.[0]?.id)
    assert.deepEqual((JSON.parse(feedback.content) as { audio: unknown }).audio, [audio])
  } else {
    assert.match(step[2]!.content, /get_generation_config/u)
    const data = JSON.parse(feedback.content.split('\n').at(-1)!) as {
      name: string
      result: { audio: unknown }
    }[]
    assert.equal(data[0]!.name, query)
    assert.deepEqual(data[0]!.result.audio, [audio])
  }
}

for (const mode of ['native', 'structured-json', 'prompt-json']) {
  test('IC-010 ' + mode + ' 只读查询后两题按序作答一次，历史和重放受原档案授权约束', async (t) => {
    const { wire, sc, id, history, ask, answerOnce, run } = await setup(mode)
    t.after(wire.close)
    const offered = await ask()
    assert.equal(offered.status, 200, offered.text)
    const card = offered.body as { questions: unknown; toolResults: { name: string; kind: string }[] }
    assert.deepEqual(
      card.toolResults.map((r) => [r.name, r.kind]),
      [
        [query, 'read'],
        [choose, 'read'],
      ],
    )
    const first = wire.inputs()
    assert.equal(first.length, 2)
    checkQueryFeedback(mode === 'native', first[1]!.messages)
    assert.deepEqual(card.questions, questions)
    const reopened = await history('ask')
    assert.equal(reopened.status, 200, reopened.text)
    assert.deepEqual(reopened.body.questions, questions)
    assert.deepEqual((await ask()).body, offered.body)
    assert.equal(wire.inputs().length, 2)
    const invalid = await run('wrong', answer, { previousTurnKey: 'ask', choiceAnswers: [0, 1] })
    assert.equal(invalid.status, 400, invalid.text)
    assert.equal(wire.inputs().length, 2)
    const done = await answerOnce()
    assert.equal(done.status, 200, done.text)
    checkWire(mode, wire.inputs())
    const page = await history('answer')
    assert.equal(page.status, 200, page.text)
    assert.deepEqual(page.body.turns, [
      { number: 1, question, answer: '请选择' },
      { number: 2, question: answer, answer: '已记录' },
    ])
    assert.equal(page.body.questions, undefined)
    const replay = await answerOnce()
    assert.equal(replay.status, 200, replay.text)
    assert.deepEqual(replay.body, done.body)
    assert.equal((await answerOnce('late')).status, 400)
    const closed = await ask()
    assert.equal(closed.status, 200)
    assert.equal((closed.body as { questions?: unknown }).questions, undefined)
    const consumed = await history('ask')
    assert.equal(consumed.status, 200, consumed.text)
    assert.equal(consumed.body.questions, undefined)
    assert.equal(wire.inputs().length, 3)
    h.simulator.setAuthorization(sc.group.namespace, audio.profileKey, 'revoked', null)
    for (const res of [
      await history('ask'),
      await history('answer'),
      await ask(),
      await answerOnce(),
      await run('next', '继续', { previousTurnKey: 'answer' }),
    ]) {
      assert.equal(res.status, 403, res.text)
      assert.doesNotMatch(res.text, /choice-voice|voice-b|已记录/u)
    }
    assert.equal(wire.inputs().length, 3)
    assert.deepEqual(await listChanges(h, sc, id), [])
  })
}
