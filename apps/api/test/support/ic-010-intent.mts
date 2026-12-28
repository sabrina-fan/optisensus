import { seedLProfile } from './mp-005-l-fixtures.mts'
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
  assert.match(image, /多步编辑保持链式来源：A→B→C/u)
  assert.match(image, /品牌、型号、轮廓和比例/u)
  assert.doesNotMatch(image, /同一纯媒体工具轮并行|自动提交/u)
  const video = await ask('video', '生成视频', 'image')
  assert.match(video, /【视频创作】.*时长/u)
  assert.match(video, /【单镜头】/u)
  assert.match(video, /文本节点不占媒体序号。/u)
  assert.match(video, /一个主要摄影机运动。[\s\S]*起始画面与结束落点/u)
  assert.doesNotMatch(video, /不再次问|只调用多个 generate_video/u)
  assert.doesNotMatch(video, /【图片创作】|【剧情与剧本 Skill/u)
  const { sheet, board, chain } = await verifyVisualContinuity(ask)
  const audio = await ask('voice', '配音并朗读')
  assert.match(audio, /【声音创作】.*音色/u)
  assert.doesNotMatch(audio, /【剧情与剧本 Skill/u)
  assert.match(audio, /1–3 句[\s\S]*约 200 个中文字符[\s\S]*最终独立对白[\s\S]*最终独立旁白/u)
  assert.match(audio, /不在句中任意切断/u)
  assert.doesNotMatch(audio, /角色图片\/设定|同一纯媒体轮并行生成/u)
  const groups = await ask('group-plan', '按场景归类')
  assert.match(groups, /场景组[\s\S]+角色参考集[\s\S]+产品参考集[\s\S]+制作状态组/u)
  assert.match(groups, /必须保持全部节点原位置/u)
  assert.doesNotMatch(groups, /arrange_nodes|create_group|delete_node/u)
  assert.doesNotMatch(
    [board, sheet, video, audio, chain].join(''),
    /generate_\w+|edit_image|get_generation_config/u,
  )
  assert.match(await ask('organize', '整理画布并分组'), /【画布整理】/u)
  const selected = await ask('selected', '继续', undefined, ['text-1'])
  assert.match(selected, /【角色设定】/u)
  assert.match(selected, /【分镜画面】/u)
  assert.doesNotMatch(selected, /【声音创作】|【视频创作】|请朗读|生成视频指令|甲角色设定表|乙分镜拼图/u)
  assert.equal(await ask('cleared', '继续', 'selected'), system)
  assert.deepEqual(await changes(), [])
}

async function verifyVisualContinuity(ask: Awaited<ReturnType<typeof reader>>['ask']) {
  const sheet = await ask('sheet', '生成一张角色设定表，四视图')
  assert.match(sheet, /【角色设定】.*身份/u)
  assert.match(sheet, /正面全身、90°侧面全身、背面全身、头肩近景/u)
  assert.match(sheet, /至少 3 张用户参考图[\s\S]+只有 1–2 张真人参考/u)
  assert.match(sheet, /照片优先[\s\S]+中灰无缝背景/u)
  const board = await ask('board', '按照分镜拼图生成多镜头广告片，生成视频')
  assert.match(
    board,
    /【剧情与剧本 Skill[\s\S]+【图片创作】[\s\S]+【分镜画面】[\s\S]+【视频创作】[\s\S]+【多镜头】/u,
  )
  assert.match(board, /默认 2×2，四个面板。[\s\S]+5×5 及以上/u)
  assert.match(board, /唯一文字是每格左上角数字徽标/u)
  assert.match(board, /所有时间块之和必须等于本次合法视频秒数/u)
  assert.doesNotMatch(board, /【单镜头】/u)
  assert.match(board, /每个面板成为一个镜头时间块。/u)
  const chain = await ask('continuity', '续写视频，修改视频的动作')
  assert.match(chain, /硬切到新角度[\s\S]*A 仍为 loading 时停止/u)
  assert.match(
    chain,
    /Restyle 完整模板[\s\S]+Partial 完整模板[\s\S]+Replace 完整模板[\s\S]+Re-plot 完整模板/u,
  )
  assert.match(await ask('extend', '续写视频，延长两秒'), /【视频续写】/u)
  assert.match(await ask('edit', '修改视频，替换主体'), /【视频编辑】/u)
  return { sheet, board, chain }
}

export async function verifyScriptPlan({ harness, initial: sc }: AssistantSuite) {
  seedLProfile(harness.simulator, sc.group.namespace, {
    profileKey: 'script-plan',
    modelId: 'synthetic-canvas-dialog-v1',
  })
  const created = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '剧本授权对照', document: canvasDoc() },
  })
  assert.equal(created.status, 201)
  const {
    canvas: { id },
  } = created.body as { canvas: { id: string } }
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['create_text_node'],
    allowedNodeIds: [],
  })
  for (const content of ['请写一个剧本', '请写一个剧本，镜头 A 和 B 独立生成视频，镜头 C 依赖 A 的结果']) {
    for (const authorized of [false, true]) {
      const body = {
        ...runBody(authorized ? grant.id : undefined, 'script-plan', content),
        ...(authorized && { turnScope: { mode: 'edit' } }),
        idempotencyKey: 'plan-' + harness.simulator.requests.length,
      }
      const before = modelRequests(harness.simulator).length
      const response = await runAssistant(harness, sc, id, body)
      assert.equal(response.status, 200, response.text)
      assert.deepEqual((await runAssistant(harness, sc, id, body)).body, response.body)
      const posts = modelRequests(harness.simulator).slice(before)
      assert.equal(posts.length, 1)
      const { input } = posts[0]!.body as { input: RequestInput }
      assert.deepEqual(
        input.messages.map((m) => m.role),
        ['system', 'user'],
      )
      assert.ok(input.messages[1]!.content.startsWith(content))
      const prompt = input.messages[0]!.content
      assert.match(prompt, /【画布创作[\s\S]+【总创作流程[\s\S]+【剧情与剧本[\s\S]+【事实优先级】/u)
      assert.equal(prompt.includes('create_text_node'), authorized)
      assert.match(
        prompt,
        /同一回复中并列规划，逐项列出来源、依赖和费用[\s\S]+媒体每轮限一项提案[\s\S]+先等待前一任务真实成功/u,
      )
      assert.deepEqual(await listChanges(harness, sc, id), [])
    }
  }
}
