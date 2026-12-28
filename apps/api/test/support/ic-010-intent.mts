import assert from 'node:assert/strict'
import { system } from '../ic-010-parity-prompt.mts'
import { createAssistantCanvas, createGrant, listChanges, runAssistant } from './canvas-assistant-http.mts'
import { runBody, type AssistantSuite } from './canvas-assistant-suite.mts'
import { GET_NODE_TOOL } from './qa-ai-egress-matrix.mts'
import { modelRequests } from './script-video-http-model-helpers.mts'

type RequestInput = { tools: unknown[]; messages: { role: string; content: string }[] }

async function reader({ harness, initial: sc }: AssistantSuite) {
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  async function ask(key: string, content: string, previousTurnKey?: string) {
    const before = modelRequests(harness.simulator).length
    const answer = await runAssistant(harness, sc, id, {
      ...runBody(grant.id, 'canvas-get-node', content),
      idempotencyKey: key,
      toolMode: 'native',
      previousTurnKey,
    })
    assert.equal(answer.status, 200, answer.text)
    const posts = modelRequests(harness.simulator).slice(before)
    assert.equal(posts.length, 2, key)
    const inputs = posts.map((post) => (post.body as { input: RequestInput }).input)
    const first = inputs[0]!
    assert.ok(first.messages.at(-1)?.content.startsWith(content + '\n\n【当前真实画布上下文 JSON】'))
    const prompt = first.messages[0]!.content
    for (const input of inputs) {
      assert.deepEqual(input.tools, [GET_NODE_TOOL])
      assert.deepEqual(input.messages[0], { role: 'system', content: prompt })
    }
    assert.match(prompt, /本轮只读/u)
    assert.match(prompt, /【总创作流程 Skill/u)
    return prompt
  }
  return { ask, changes: () => listChanges(harness, sc, id) }
}

// 原版 canvas-agent-skills.ts:17–85 的领域选择，用合成输入核对语义及组合，不复制指令正文。
export async function verifyIntent(suite: AssistantSuite) {
  const { ask, changes } = await reader(suite)
  assert.equal(await ask('neutral', '  你好\n'), system)
  assert.equal(await ask('story', '写一段剧本'), system)
  const image = await ask('image', '生成一张图片', 'story')
  assert.doesNotMatch(image, /【剧情与剧本 Skill/u)
  assert.match(image, /【图片创作】.*构图/u)
  const video = await ask('video', '生成视频', 'image')
  assert.match(video, /【视频创作】.*时长/u)
  assert.match(video, /【单镜头】/u)
  assert.doesNotMatch(video, /【图片创作】|【剧情与剧本 Skill/u)
  const sheet = await ask('sheet', '生成一张角色设定表，四视图')
  assert.match(sheet, /【角色设定】.*身份/u)
  const board = await ask('board', '按照分镜拼图生成多镜头广告片，生成视频')
  assert.match(
    board,
    /【剧情与剧本 Skill[\s\S]+【图片创作】[\s\S]+【分镜画面】[\s\S]+【视频创作】[\s\S]+【多镜头】/u,
  )
  assert.doesNotMatch(board, /【单镜头】/u)
  assert.match(await ask('extend', '续写视频，延长两秒'), /【视频续写】/u)
  assert.match(await ask('edit', '修改视频，替换主体'), /【视频编辑】/u)
  const audio = await ask('voice', '配音并朗读')
  assert.match(audio, /【声音创作】.*音色/u)
  assert.doesNotMatch(audio, /【剧情与剧本 Skill/u)
  assert.match(await ask('organize', '整理画布并分组'), /【画布整理】/u)
  assert.deepEqual(await changes(), [])
}
