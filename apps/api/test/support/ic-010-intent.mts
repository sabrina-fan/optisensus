import assert from 'node:assert/strict'
import { system } from '../ic-010-parity-prompt.mts'
import {
  apiCall,
  canvasBase,
  canvasDoc,
  createGrant,
  listChanges,
  runAssistant,
} from './canvas-assistant-http.mts'
import { runBody, type AssistantSuite } from './canvas-assistant-suite.mts'
import { GET_NODE_TOOL } from './qa-ai-egress-matrix.mts'
import { modelRequests } from './script-video-http-model-helpers.mts'

type RequestInput = { tools: unknown[]; messages: { role: string; content: string }[] }

async function reader({ harness, initial: sc }: AssistantSuite) {
  const document = canvasDoc()
  document.nodes[0]!.metadata = { content: '甲角色设定表', prompt: '乙分镜拼图', internal: '生成视频指令' }
  document.nodes[1]!.title = '请朗读'
  const created = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '合成意图场景', document },
  })
  assert.equal(created.status, 201)
  const { canvas } = created.body as { canvas: { id: string } }
  const id = canvas.id
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  async function ask(key: string, content: string, previousTurnKey?: string, selectedNodeIds: string[] = []) {
    const before = modelRequests(harness.simulator).length
    const answer = await runAssistant(harness, sc, id, {
      ...runBody(grant.id, 'canvas-get-node', content),
      idempotencyKey: key,
      toolMode: 'native',
      previousTurnKey,
      selectedNodeIds,
    })
    assert.equal(answer.status, 200, answer.text)
    const posts = modelRequests(harness.simulator).slice(before)
    assert.equal(posts.length, 2, key)
    const inputs = posts.map((post) => (post.body as { input: RequestInput }).input)
    const first = inputs[0]!
    const mapping = selectedNodeIds.length
      ? '\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）'
      : ''
    assert.ok(
      first.messages.at(-1)?.content.startsWith(content + mapping + '\n\n【当前真实画布上下文 JSON】'),
    )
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
  const selected = await ask('selected', '继续', undefined, ['text-1'])
  assert.match(selected, /【角色设定】/u)
  assert.match(selected, /【分镜画面】/u)
  assert.doesNotMatch(selected, /【声音创作】|【视频创作】|请朗读|生成视频指令|甲角色设定表|乙分镜拼图/u)
  assert.equal(await ask('cleared', '继续', 'selected'), system)
  assert.deepEqual(await changes(), [])
}
