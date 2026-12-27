# QA-AI 业务回环补测 · 2026-12-27 UTC

业务仓 feature/sunwentong b6b26f3a，中台 b1dc0579，均有并行改动。原版版本和文件摘要沿用 [主审计](prompt-parity-audit-20261227.md)。只读核对原文，先从本地合成业务入口取 6 份请求，再以独立进程将脱敏 JSON 交给百炼适配器，回环 11 次。文本模型代号 qa-text，JM 以合成 WAV URL 代替媒体授权。服务仅监听 127.0.0.1。此处验证适配器映射和指定解析入口，线上路由、模型版本、存储传输及计量待验。

## 出口与回执

- **IC-006**　原版 upstream/service/workflow_agent.go:51–64,212–237。普通 Chat 两条分支均要求 temperature 0.2，Gemini 改用 generateContent，另待核。新版 image-workflows/assistant.ts:107 → drafts → 模拟中台。专用词保留内部换行和两个空格，空设置回退短词，用户消息保留换行和行首空格，非 JSON 响应返回 422。两个请求都含 0.2，百炼 bailian-provider.ts:138–145 最终均缺 temperature。这条差异已由实际业务参数复现。原版没有在此指定 max_tokens，旧探针的 97 仅属独立样例。
- **IC-010**　原版 upstream/web/src/services/api/canvas-agent.ts:285–299,369–403,659–686。Chat 有工具时 tool_choice 为 auto，工具回执带 name。用原有授权版系统词和单个 update_text_node 工具验证，保留提案语义差异。首轮 system/user，次轮 system/user/assistant/tool/user。参数 JSON、工具描述、换行、标点和顺序按完整对象比较。两轮均缺 tool_choice，第二轮 messages[3].name 缺 update_text_node，见中台 dialogue.ts:158 与 bailian-provider.ts:138。原版完整技能、Responses、Gemini 和推理历史待核。
- **IC-010 输出**　原版对 length、content_filter、max_tokens 中止，百炼同步回环三种均返回 succeeded 和未完文本。原版 content 为 null 时按空字符串接收工具。首次探针在适配器直接断言参数对象失败，查明 bailian-provider.ts:160 返回 JSON 字符串，output-policy.ts:54,138 再按工具定义解码。复跑逐层验证字符串与对象。纯工具回执经该策略后缺 text，交给 canvas-assistant-output.ts:25,103 时返回 undefined，带空字符串的对照组通过。canvas-assistant-run.ts:246–247 对解析失败返回 invalid_response。此处为分层回放，尚缺中台持久化至业务 HTTP 全程证据。
- **CY-010/011**　原版 CY-Studio/app/book_studio.py:454–479 和 planner.py:316–348。三页正文各 241 码点，沿用原版普通选题 system/user 独立指纹。Chat 可带 reasoning_effort，Responses 用 input、store=false 和可选 reasoning.effort。实际业务档案 parameters 为空。原版 length 或纯空白报错，百炼同步回环保留截断 JSON 和两个空格并报成功。交给 book-studio-ideas-support.ts:77 后均报 BOOK_AI_INVALID_OUTPUT。正常选题保存和重开由 qa-booktext-ideas 验证。调研绑定、推理档位及 Responses 仍待核。
- **JM-004**　原版 即梦自动生成工作台/app/transcription.py:19–48,68，core.py:334–357。先去首尾空白，按码点检查 600 字，再分割去重，最多 60 项。原版 medium/small、zh、beam 5、temperature 0、VAD 500/400 ms、逐词、禁跨段、20 秒块。百炼档案仅映射声明字段。本次单个 user 内依次为 hints 文本、完整 prompt、input_audio，参数 wav、字符串 16000、language_hints 数组 zh。hints 相对原始 hotwords 从 UTF-8 字节 0 增加“可能出现的词语：”，prompt 沿用原文。Whisper 解码与热词独立通道仍有差异。无句且有全文时保留末字、无伪造时间。空全文缺 sentence 报 ambiguous，空全文加空数组得到空 transcripts。业务空时间轴另经 HTTP 验证。
- **保存与重试**　JM-004 新测试从上传后提交，10 秒两遍口播按 0–4280 和 5760–9720 ms 保存。校订后解码失败、空结果重开均保留原文、备份、人工稿和版本，成功重识别仅追加一份人工稿备份，四次主动提交四个键。丢号重试复用原键另见 jm-004-recovery-http 与 jm-004-lookup-http。JM-005/013 覆盖已受理后撤权、超时、重启和单次结算。IC-010 重开与历史预算、CY 时间轴和语音合成的模型版本、音色、参数、授权和缓存损坏分别由下列套件核对。时间粒度仅验证指纹变化。
- **授权复用**　复算 real-spotcheck-20261225.json、happywan-smoke-20261226.json 的 SHA-256 与主审计末表一致。ff502db5 的百炼及语音实现、15b296d7 的 HappyWan 和 Seedance 与当前版本有差异。沿用历史回执及阻断记录，当前同版同路径受理、结果、持久化及费用仍待授权核验。本轮真实调用 0。

## 复跑

先构建 API，在业务仓根目录执行。差异路径和状态直接输出，退出 0 只表示采集与样例断言完成。指纹为本轮观测值，禁止用作原版预期。

```sh
python3 - <<'PY'
from pathlib import Path
import os, subprocess
doc = Path('.scratch/delivery/evidence/QA-AI/business-loopback-20261227.md').read_text()
def run(index, cwd='.', **values):
    script = doc.split('```js\n')[index].split('\n```', 1)[0]
    args = ['node'] + (['--import','tsx'] if index == 2 else []) + ['--input-type=module']
    return subprocess.check_output(args, input=script, cwd=cwd, timeout=240 if index==1 else 30,
                                   text=True, env=dict(os.environ, **values))
samples = run(1).strip().splitlines()[-1]
report = run(2, '../tc-agent-runtime', QA_SAMPLES=samples)
print(report)
receipts = next(line[9:] for line in report.splitlines() if line.startswith('receipts '))
print(run(3, QA_RECEIPTS=receipts))
PY
```

<details>
<summary>业务入口、供应商回环与回执解析</summary>

```js
import assert from 'node:assert/strict'
import {
  createAssistantCanvas,
  createGrant,
  runAssistant,
} from './apps/api/test/support/canvas-assistant-http.mts'
import { runBody, startAssistantSuite } from './apps/api/test/support/canvas-assistant-suite.mts'
import { modelRequests, modelSubmitBody } from './apps/api/test/support/script-video-http-model-helpers.mts'
import { startApiHttpTestEnvironment } from './apps/api/test/support/api-http-test-env.mts'
import { setupTranscriptionBase } from './apps/api/test/support/jm-004-transcription-happy.mts'
import { apiContext } from './apps/api/test/support/jm-010-generation-api-checks.mts'
import { transcribe } from './apps/api/test/support/jm-004-http-support.mts'
import { system } from './apps/api/test/ic-010-parity-prompt.mts'
const { harness: h, initial: sc } = await startAssistantSuite()
const samples = []
try {
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedNodeIds: ['text-1'],
    allowedTools: ['update_text_node'],
  })
  for (const [key, text] of [
    ['first', '更新\n“甲”'],
    ['second', '再改一次。'],
  ]) {
    const result = await runAssistant(h, sc, id, {
      ...runBody(grant.id, 'canvas-update', text),
      idempotencyKey: 'turn-' + key,
      ...(key === 'second' ? { previousTurnKey: 'turn-first' } : {}),
    })
    assert.equal(result.status, 200)
  }
  for (const post of modelRequests(h.simulator).map(modelSubmitBody)) {
    assert.equal(
      post.input.messages[0].content,
      system.replace('授权工具：get_node', '授权工具：update_text_node'),
    )
    samples.push({ input: post.input, parameters: post.parameters, purpose: post.purpose })
  }
  assert.equal(samples.length, 2)
} finally {
  await h.close()
}
const env = await startApiHttpTestEnvironment({ batch: 'jm', label: 'QA-AI 回环', models: true })
try {
  const sim = env.modelsSimulator
  const base = await setupTranscriptionBase(apiContext(env), env.platform, sim, 'qa-forward')
  const ns = base.group.namespace
  sim.seedCredential(ns, { alias: 'qa-asr', provider: 'bailian', mode: 'encrypted', secret: 'synthetic' })
  sim.seedProfile(ns, {
    purpose: 'speech.transcribe',
    profileKey: 'qa-dual',
    displayName: '合成转写',
    provider: 'bailian',
    credentialAlias: 'qa-asr',
    modelId: 'qwen-audio-3.0-asr-flash',
    capabilities: ['speech.transcribe'],
    parameters: {
      language: { type: 'string', required: false, default: 'zh' },
      hints: { type: 'string', required: false },
      prompt: { type: 'string', required: false },
    },
  })
  const result = await transcribe(base.ctx, base.group, base.project.id, base.task.id, {
    modelProfileKey: 'qa-dual',
    keywords: '合成词, 末字；合成词',
  })
  assert.equal(result.status, 202)
  const orders = sim.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions')
  assert.equal(orders.length, 1)
  samples.push(orders[0].body.model)
} finally {
  await env.stop()
}
import { startBookStudioApiHarness } from './apps/api/test/support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './apps/api/test/support/projects-http-flow.mts'
import { studioPdf } from './apps/api/test/support/book-studio-fixture.mts'
import { importStudioBook, generateIdeas } from './apps/api/test/support/book-studio-http-client.mts'
import { seedLProfile } from './apps/api/test/support/mp-005-l-fixtures.mts'

const cy = await startBookStudioApiHarness()
try {
  const group = await createSyntheticGroup(cy.ctx, 'qa-ideas', 'cy')
  const profileKey = 'book-ideas-default'
  seedLProfile(cy.simulator, group.namespace, {
    profileKey,
    modelId: 'synthetic-book-ideas',
    purpose: 'book.ideas',
    parameters: {},
  })
  cy.simulator.publish(group.namespace, profileKey, {})
  const p =
    '实操步骤"\\' + '甲'.repeat(19) + ('\n' + '乙'.repeat(26)).repeat(7) + '\n' + '丙'.repeat(25) + '𠀀'
  const book = await importStudioBook(cy.ctx, group, studioPdf([p, '', '', p, p, p]))
  await generateIdeas(cy.ctx, group, book.id, { mode: 'ai' })
  assert.equal(cy.submissions.length, 1)
  samples.push(cy.submissions[0])
} finally {
  await cy.stop()
}
import { setup, imageWorkflowsPath } from './apps/api/test/support/ic-006-image-workflow-support.mts'
import { startModelHarness } from './apps/api/test/support/mp-005-harness.mts'
import { configureTestModelBudget } from './apps/api/test/support/model-budget-test-api.mts'
const design = await startModelHarness({ platform: true })
try {
  const state = await setup(design, { profileKey: 'image-default' }, '海风')
  const { group } = state.sc
  seedLProfile(design.simulator, group.namespace, {
    profileKey: 'design',
    modelId: 'ic-design',
    parameters: { temperature: { type: 'number' } },
  })
  await configureTestModelBudget(design.base, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'ic-design',
  })
  for (const systemPrompt of ['  专用\n  词  ', '']) {
    const result = await design.request(imageWorkflowsPath(state.sc, state.projectId) + '/drafts', {
      method: 'POST',
      cookie: group.account.cookie,
      body: {
        profileKey: 'design',
        prompt: '  海风\n 云  ',
        systemPrompt,
        idempotencyKey: 'design-' + systemPrompt.length,
      },
    })
    assert.equal(result.status, 422)
  }
  for (const req of modelRequests(design.simulator)) samples.push(modelSubmitBody(req))
} finally {
  await design.close()
}
assert.equal(samples.length, 6)
console.log(JSON.stringify(samples.map(({ input, parameters, purpose }) => ({ input, parameters, purpose }))))
```

```js
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { evaluateSuccessOutput } from './platform/api/src/models/output-policy.ts'
import { BailianModelProviderAdapter } from './platform/api/src/models/bailian-provider.ts'
const [first, second, jm, cy, ...designs] = JSON.parse(process.env.QA_SAMPLES)
const hash = (text) => createHash('sha256').update(text).digest('hex')
const seen = []
let reply
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = JSON.parse(Buffer.concat(chunks).toString())
  seen.push(body)
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(reply))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const adapter = new BailianModelProviderAdapter({ allowPrivateNetwork: true })
  const send = async (sample, response) => {
    reply = response
    const { purpose, input, parameters } = sample
    return adapter.invoke({
      invocationId: 'qa',
      idempotencyKey: 'qa-' + seen.length,
      purpose,
      input,
      parameters,
      modelId: purpose === 'speech.transcribe' ? 'qwen-audio-3.0-asr-flash' : 'qa-text',
      configVersion: 1,
      credential: { alias: 'qa', mode: 'encrypted', secret: 'synthetic' },
      providerOptions: { endpoint: 'http://127.0.0.1:' + server.address().port, timeoutMs: 3000 },
    })
  }
  const tool = {
    name: 'update_text_node',
    description: '更新授权范围内文本节点的标题或正文',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        nodeId: { type: 'string', minLength: 1, maxLength: 128 },
        title: { type: 'string', minLength: 1, maxLength: 200 },
        content: { type: 'string', maxLength: 8000 },
      },
      required: ['nodeId'],
    },
  }
  assert.deepEqual(first.input.tools, [tool])
  const call = {
    id: 'call-1',
    type: 'function',
    function: {
      name: 'update_text_node',
      arguments: '{"nodeId":"text-1","title":"助手更新标题","content":"助手更新正文"}',
    },
  }
  const messages = [first.input.messages[0], { role: 'user', content: '更新\n“甲”' }]
  const tools = [{ type: 'function', function: tool }]
  const ok = await send(first, { choices: [{ message: { content: null, tool_calls: [call] } }] })
  assert.equal(ok.output.toolCalls[0].arguments, call.function.arguments)
  const evaluated = evaluateSuccessOutput(ok.output, { tools: first.input.tools, stream: false }, [])
  assert.equal(evaluated.ok, true)
  assert.deepEqual(evaluated.output.toolCalls, second.input.messages[2].toolCalls)
  const receipts = { tool: evaluated.output, ideas: [] }
  const diffs = []
  function compare(actual, expected, path) {
    if (typeof expected === 'object' && expected !== null && typeof actual === 'object' && actual !== null) {
      assert.equal(Array.isArray(actual), Array.isArray(expected))
      for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
        compare(actual[key], expected[key], path + '.' + key)
      }
    } else if (actual !== expected) diffs.push(path)
  }
  compare(seen[0], { model: 'qa-text', messages, tools, tool_choice: 'auto' }, 'turn1')
  const history = [
    ...messages,
    { role: 'assistant', content: '已完成画布工具调用', tool_calls: [call] },
    {
      role: 'tool',
      content: '{"proposed":true,"nodeId":"text-1","title":"助手更新标题"}',
      tool_call_id: 'call-1',
      name: 'update_text_node',
    },
    { role: 'user', content: '再改一次。' },
  ]
  const original = { model: 'qa-text', messages: history, tools, tool_choice: 'auto' }
  for (const reason of ['length', 'content_filter', 'max_tokens']) {
    const result = await send(second, { choices: [{ finish_reason: reason, message: { content: '未完' } }] })
    const actual = seen.at(-1)
    compare(actual, original, 'turn2')
    console.log(reason, result.status, actual.tool_choice, actual.messages[3].name)
  }
  console.log('IC differences', [...new Set(diffs)])
  const audioUrl = 'https://audio.example.test/qa.wav'
  const speech = { ...jm, input: { audioUrl, format: 'wav', sampleRate: 16000 } }
  const transcript = await send(speech, { output: { text: '末字。', sentence: [] } })
  assert.deepEqual(transcript.output.transcription.transcripts, [
    { channel_id: 0, sentences: [{ text: '末字。', words: [] }] },
  ])
  const content = [
    { type: 'input_text', text: '可能出现的词语：合成词，末字' },
    { type: 'input_text', text: '大家好，今天和大家聊一聊。可能出现的词语：合成词，末字。' },
    { type: 'input_audio', input_audio: { data: audioUrl } },
  ]
  assert.deepEqual(seen.at(-1), {
    model: 'qwen-audio-3.0-asr-flash',
    input: { messages: [{ role: 'user', content }] },
    parameters: { format: 'wav', sample_rate: '16000', language_hints: ['zh'] },
  })
  await assert.rejects(send(speech, { output: { text: '' } }), { kind: 'ambiguous' })
  console.log(
    'empty array',
    JSON.stringify((await send(speech, { output: { text: '', sentence: [] } })).output),
  )
  const [sys, user] = cy.input.messages
  assert.equal(hash(sys.content), 'f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d')
  assert.equal(hash(user.content), 'a389096a40d7ced17b6b5cc8aec2ad7921fdbdc21ecfbe1556685aea05e57d2d')
  assert.deepEqual(cy.parameters, {})
  for (const [reason, text] of [
    ['length', '{"ideas":'],
    ['stop', '  '],
  ]) {
    const parsed = await send(cy, { choices: [{ finish_reason: reason, message: { content: text } }] })
    receipts.ideas.push(parsed.output.text)
    console.log('CY', reason, parsed.status, JSON.stringify(parsed.output))
    assert.deepEqual(seen.at(-1), {
      model: 'qa-text',
      messages: [
        { role: 'system', content: sys.content },
        { role: 'user', content: user.content },
      ],
    })
  }
  const systems = ['专用\n  词', '你是一个创意工作流设计助手。根据用户描述生成一个JSON格式的工作流模板。']
  assert.equal(designs.length, 2)
  for (const [index, design] of designs.entries()) {
    const messages = [
      { role: 'system', content: systems[index] },
      { role: 'user', content: '海风\n 云' },
    ]
    assert.deepEqual(design.parameters, { temperature: 0.2 })
    assert.deepEqual(design.input, { messages })
    await send(design, { choices: [{ message: { content: '非 JSON' } }] })
    compare(seen.at(-1), { model: 'qa-text', messages, temperature: 0.2 }, 'design' + index)
  }
  console.log('diff', Array.from(new Set(diffs)))
  console.log('receipts', JSON.stringify(receipts))
  console.log(seen.map((body) => hash(JSON.stringify(body))))
} finally {
  server.closeAllConnections()
  server.close()
}
```

```js
import { parseAssistantStep } from './apps/api/dist/canvas-assistant-output.js'
import { aiIdeasOrThrow } from './apps/api/dist/book-studio-ideas-support.js'
import assert from 'node:assert/strict'
const { tool, ideas } = JSON.parse(process.env.QA_RECEIPTS)
console.log('tool-only accepted', !!parseAssistantStep(tool, 1, true, []))
assert.deepEqual(parseAssistantStep({ ...tool, text: '' }, 1, true, [])?.toolCalls, tool.toolCalls)
for (const text of ideas) {
  assert.throws(() => aiIdeasOrThrow(text, new Set([4, 5, 6]), new Date(), 'qa', new Set()), {
    code: 'BOOK_AI_INVALID_OUTPUT',
  })
}
console.log('rejected invalid idea replies', ideas.length)
```

</details>

按序为 IC-010 首轮、次轮三种终止原因、JM-004 三种转写回执、CY-011 两种文本回执、IC-006 专用词与短回退。SHA-256 取解码后请求体 JSON.stringify 的 UTF-8。

```text
length succeeded undefined undefined
content_filter succeeded undefined undefined
max_tokens succeeded undefined undefined
IC differences [ 'turn1.tool_choice', 'turn2.messages.3.name', 'turn2.tool_choice' ]
empty array {"transcription":{"transcripts":[]}}
CY length succeeded {"text":"{\"ideas\":"}
CY stop succeeded {"text":"  "}
diff [
  'turn1.tool_choice',
  'turn2.messages.3.name',
  'turn2.tool_choice',
  'design0.temperature',
  'design1.temperature'
]
receipts {"tool":{"toolCalls":[{"id":"call-1","name":"update_text_node","arguments":{"nodeId":"text-1","title":"助手更新标题","content":"助手更新正文"}}]},"ideas":["{\"ideas\":","  "]}
[
  '5df20464faabdcdecc0b523b0d91ae83e9e6aa7c7d4a1ce3e13bf4b90026d0bd',
  'e969c5509acaad7077a6f21a84b1c0b48ade2aaf56b361f49d5cd084345aa992',
  'e969c5509acaad7077a6f21a84b1c0b48ade2aaf56b361f49d5cd084345aa992',
  'e969c5509acaad7077a6f21a84b1c0b48ade2aaf56b361f49d5cd084345aa992',
  'c2b2dc8d567a07cfcf04d3debffafb8fac38975e420d47d8db648e941d2f5617',
  'c2b2dc8d567a07cfcf04d3debffafb8fac38975e420d47d8db648e941d2f5617',
  'c2b2dc8d567a07cfcf04d3debffafb8fac38975e420d47d8db648e941d2f5617',
  'c7d084e80410a7c092b8b1ecfce1dd0812bd44336521f9fc8d68b0db03a92cd2',
  'c7d084e80410a7c092b8b1ecfce1dd0812bd44336521f9fc8d68b0db03a92cd2',
  'febaa4a25f575fa5b5b0095303b36884489dd398a99d9cfe0cf1881edb5b7118',
  '6a28bb133c1374a9aefafeadff920bc0a894715339c36600ee536e8956bf3978'
]
tool-only accepted false
rejected invalid idea replies 2
```
