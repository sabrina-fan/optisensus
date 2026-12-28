import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { startAssistantSuite, runBody } from './support/canvas-assistant-suite.mts'
import { createAssistantCanvas, createGrant, runAssistant } from './support/canvas-assistant-http.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { apiCall, assistantPath, mcpCall, rpc, revokeGrant } from './support/canvas-assistant-http.mts'

const { harness, initial: sc, next } = await startAssistantSuite()
after(() => harness.close())
const path = '/system-prompts'
const defaults = { image: '', video: '', text: '合成默认指令', workflow: '', workflowAgent: '' }
const skill = {
  id: 'outline',
  enabled: true,
  instruction: '参阅 beats.md',
  files: [{ path: 'beats.md', content: 'SYNTH-ATTACHMENT' }],
}
function save(items: unknown[]) {
  return harness.api(sc, path, { method: 'PUT', body: { ...defaults, systemSkills: JSON.stringify(items) } })
}
async function configure() {
  const saved = await save([skill])
  assert.equal(saved.status, 200, saved.text)
  const member = await harness.addMember(sc)
  const view = await harness.api(sc, path, { cookie: member.cookie })
  assert.doesNotMatch(view.text, /SYNTH-ATTACHMENT/)
  const options = (view.body as { skillOptions: { id: string; selection: string }[] }).skillOptions
  assert.equal(options[0]?.id, skill.id)
  return options[0]!.selection
}
test('IC-010 管理员配置，成员仅看技能选项，附件只在主动选择的只读授权轮声明', async () => {
  const selection = await configure()
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const body = runBody(grant.id, 'canvas-summary')
  for (const selected of [false, true]) {
    const response = await runAssistant(harness, sc, id, {
      ...body,
      ...(selected && { systemSkill: selection }),
    })
    assert.equal(response.status, 200, response.text)
    const input = JSON.stringify(harness.simulator.requests.at(-1)?.body)
    assert.equal(input.includes('read_skill_file'), selected)
    assert.equal(input.includes('beats.md'), selected)
    assert.equal(input.includes('按相对路径读取当前激活系统 Skill 的附属 Markdown 或文本文件'), selected)
    assert.doesNotMatch(input, /SYNTH-ATTACHMENT/)
    const sent = harness.simulator.requests.at(-1)?.body as {
      input: { messages: { role: string; content: string }[] }
    }
    const system = sent.input.messages.find((message) => message.role === 'system')?.content ?? ''
    assert.equal(system.includes('【画布创作 Agent 公共执行手册】'), true)
    assert.equal(system.includes('【总创作流程 Skill'), !selected)
    assert.equal(system.includes('【剧情与剧本 Skill'), !selected)
    if (selected) assert.match(system, /本轮所选系统技能[\s\S]+【事实优先级】[\s\S]+本轮授权工具/u)
  }
  const response = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-summary', '根据角色设定表生成图片和生成视频'),
    systemSkill: selection,
  })
  assert.equal(response.status, 200, response.text)
  const { input } = harness.simulator.requests.at(-1)!.body as { input: { messages: { content: string }[] } }
  const prompt = input.messages[0]!.content
  assert.match(prompt, /本轮所选系统技能/u)
  assert.doesNotMatch(prompt, /【总创作流程 Skill|【剧情与剧本 Skill|【角色设定】|【图片创作】|【视频创作】/u)
  assert.equal((await harness.api(await next(), path)).text.includes('outline'), false)
})

async function requestFile(args: unknown) {
  const base = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('refs-' + harness.simulator.requests.length, { profileKey: 'canvas-summary' }),
  })
  const output = { text: '查看', toolCalls: [{ id: 'ref', name: 'read_skill_file', arguments: args }] }
  harness.simulator.overrideNext(202, {
    invocation: { ...invocationOf(base, 202), status: 'succeeded', output },
    traceId: 'trace-refs',
    contractVersion: SIM005_VERSION,
    replayed: false,
  })
}

test('IC-010 附件只回传当前轮模型，停用后历史、重试与后续请求无附件', async () => {
  const systemSkill = await configure()
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const body = { ...runBody(grant.id, 'canvas-summary'), systemSkill, idempotencyKey: 'refs-first' }
  await requestFile({ skillId: 'outline', path: 'beats.md' })
  const result = await runAssistant(harness, sc, id, body)
  assert.equal(result.status, 200, result.text)
  assert.match(JSON.stringify(harness.simulator.requests.at(-1)?.body), /SYNTH-ATTACHMENT/)
  assert.doesNotMatch(result.text, /SYNTH-ATTACHMENT/)
  assert.equal((await save([{ ...skill, enabled: false }])).status, 200)
  assert.equal((await runAssistant(harness, sc, id, body)).status, 403)
  const switched = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  assert.equal(
    (
      await runAssistant(harness, sc, id, {
        ...runBody(switched.grant.id, 'canvas-summary'),
        previousTurnKey: 'refs-first',
      })
    ).status,
    403,
  )
  const history = await apiCall(harness, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: {
      grantId: grant.id,
      profileKey: 'canvas-summary',
      modelId: 'vendor-l-canvas-summary-v1',
      configVersion: 1,
      canvasVersion: 1,
      turnKey: 'refs-first',
    },
  })
  assert.equal(history.status, 200, history.text)
  assert.doesNotMatch(history.text, /已读取画布|SYNTH-ATTACHMENT/)
  const follow = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-summary'),
    previousTurnKey: 'refs-first',
  })
  assert.equal(follow.status, 200, follow.text)
  assert.doesNotMatch(
    JSON.stringify(harness.simulator.requests.at(-1)?.body),
    /SYNTH-ATTACHMENT|read_skill_file/,
  )
})

test('IC-010 配置拒绝用户来源、任意路径、重复、空白与正文未引用的附件', async () => {
  const systemSkill = await configure()
  for (const invalid of [
    { ...skill, source: 'user' },
    { ...skill, instruction: '不含文件' },
    { ...skill, files: [...skill.files, ...skill.files] },
    { ...skill, files: [{ path: 'beats.md', content: ' ' }] },
    ...['../beats.md', '/tmp/beats.md', 'https://example.invalid/a.md', 'a%2fb.md', 'x.sh', 'SKILL.md'].map(
      (path) => ({ ...skill, instruction: path, files: [{ path, content: '合成' }] }),
    ),
  ])
    assert.equal((await save([invalid])).status, 400)
  const member = await harness.addMember(sc)
  assert.equal(
    (
      await harness.api(sc, path, {
        cookie: member.cookie,
        method: 'PUT',
        body: { ...defaults, systemSkills: '[]' },
      })
    ).status,
    403,
  )
  assert.doesNotMatch(
    (await harness.api(sc, path + '?editSkills=1', { cookie: member.cookie })).text,
    /SYNTH-ATTACHMENT/,
  )
  assert.ok((await harness.api(sc, path)).text.includes(systemSkill))
})

test('IC-010 MCP、媒体、无授权、授权不匹配、跨空间、撤权均不能取附件', async () => {
  const systemSkill = await configure()
  const { id } = await createAssistantCanvas(harness, sc)
  const issue = (name: string) =>
    createGrant(harness, sc, id, { allowedTools: [name], allowedNodeIds: ['text-1'] })
  const { grant, token } = await issue('get_canvas_summary')
  const listed = await mcpCall(harness, rpc('tools/list'), token)
  assert.equal(listed.status, 200)
  assert.doesNotMatch(listed.text, /read_skill_file|SYNTH-ATTACHMENT/)
  const medium = await issue('popost_get_project')
  const edit = await issue('update_text_node')
  const other = await next()
  const target = await createAssistantCanvas(harness, other)
  const otherGrant = await createGrant(harness, other, target.id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const payload = (key?: string) => ({
    ...runBody(key, 'canvas-summary'),
    systemSkill,
    idempotencyKey: 'ref-check',
  })
  const count = harness.simulator.requests.length
  assert.equal((await runAssistant(harness, other, target.id, payload(otherGrant.grant.id))).status, 403)
  assert.equal((await runAssistant(harness, sc, id, payload())).status, 400)
  assert.equal((await runAssistant(harness, sc, id, payload(edit.grant.id))).status, 403)
  assert.equal((await runAssistant(harness, sc, id, payload(medium.grant.id))).status, 400)
  assert.equal(
    (await runAssistant(harness, sc, id, { ...payload(grant.id), turnScope: { mode: 'edit' } })).status,
    400,
  )
  assert.equal((await revokeGrant(harness, sc, id, grant.id)).status, 200)
  assert.equal((await runAssistant(harness, sc, id, payload(grant.id))).status, 403)
  assert.equal(harness.simulator.requests.length, count)
})

test('IC-010 伪造参数、越权读取、未选择和无附件', async () => {
  const systemSkill = await configure()
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const body = runBody(grant.id, 'canvas-summary')
  const args = { skillId: 'outline', path: 'beats.md' }
  for (const invalid of [
    { ...args, skillId: 'personal' },
    { ...args, path: '../beats.md' },
    { ...args, path: 'missing.md' },
    { ...args, path: 'https://example.invalid' },
    { ...args, command: 'run' },
  ]) {
    await requestFile(invalid)
    assert.equal((await runAssistant(harness, sc, id, { ...body, systemSkill })).status, 403)
  }
  await requestFile(args)
  assert.equal((await runAssistant(harness, sc, id, body)).status, 403)
  assert.equal((await save([{ ...skill, files: [] }])).status, 200)
  const options = (await harness.api(sc, path)).body as { skillOptions: { selection: string }[] }
  const result = await runAssistant(harness, sc, id, {
    ...body,
    systemSkill: options.skillOptions[0]!.selection,
  })
  assert.equal(result.status, 200, result.text)
  assert.doesNotMatch(
    JSON.stringify(harness.simulator.requests.at(-1)?.body),
    /read_skill_file|SYNTH-ATTACHMENT/,
  )
})

const legacyText = '\u001eIC_SYSTEM_SKILLS_V1\n["正文",[],"version"]'
const legacySave = (text: string) => harness.api(sc, path, { method: 'PUT', body: { ...defaults, text } })
async function currentSelection() {
  const view = await harness.api(sc, path)
  assert.equal(view.status, 200, view.text)
  return (view.body as { skillOptions?: { selection: string }[] }).skillOptions?.[0]?.selection
}

test('IC-010 原有控制字符前缀仍是正文，五字段更新保留技能和绑定', async () => {
  const selected = await configure()
  const saved = await legacySave(legacyText)
  assert.equal(saved.status, 200, saved.text)
  assert.deepEqual(saved.body, { status: 'ok', systemPrompts: { ...defaults, text: legacyText } })
  const read = await harness.api(sc, path)
  assert.equal((read.body as { systemPrompts: { text: string } }).systemPrompts.text, legacyText)
  assert.equal(await currentSelection(), selected)
  assert.equal((await save([skill])).status, 200)
  assert.equal(await currentSelection(), selected)
})

test('IC-010 五项并发保存不回滚附件，替换或清空使旧选择失效', async () => {
  const before = await configure()
  const replacement = { ...skill, files: [{ path: 'beats.md', content: '更新后的合成资料' }] }
  const writes = await Promise.all([legacySave('A'), save([replacement]), legacySave('B')])
  for (const write of writes) assert.equal(write.status, 200, write.text)
  const after = await currentSelection()
  assert.ok(after)
  assert.notEqual(after, before)
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const body = runBody(grant.id, 'canvas-summary')
  const count = harness.simulator.requests.length
  assert.equal((await runAssistant(harness, sc, id, { ...body, systemSkill: before })).status, 403)
  assert.equal(harness.simulator.requests.length, count)
  for (const response of await Promise.all([legacySave('C'), legacySave('D')]))
    assert.equal(response.status, 200)
  assert.equal(await currentSelection(), after)
  await requestFile({ skillId: 'outline', path: 'beats.md' })
  const read = await runAssistant(harness, sc, id, { ...body, systemSkill: after })
  assert.equal(read.status, 200, read.text)
  const sent = JSON.stringify(harness.simulator.requests.at(-1)?.body)
  assert.match(sent, /更新后的合成资料/)
  assert.doesNotMatch(sent, /SYNTH-ATTACHMENT/)
  const view = await harness.api(sc, path + '?editSkills=1')
  assert.match(view.text, /更新后的合成资料/)
  const clear = await harness.api(sc, path, { method: 'PUT', body: { ...defaults, systemSkills: '' } })
  assert.equal(clear.status, 200, clear.text)
  assert.equal(await currentSelection(), undefined)
  assert.doesNotMatch((await harness.api(sc, path + '?editSkills=1')).text, /更新后的合成资料/)
  assert.equal((await save([replacement])).status, 200)
  assert.notEqual(await currentSelection(), after)
})

test('IC-010 只读技能轮不得利用选择题把附件内容写入本人会话历史', async () => {
  const systemSkill = await configure()
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary', 'present_choices', 'set_agent_state'],
    allowedNodeIds: ['text-1'],
  })
  const body = { ...runBody(grant.id, 'canvas-summary'), systemSkill, idempotencyKey: 'refs-choices' }
  const base = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('refs-stub-choices', { profileKey: 'canvas-summary' }),
  })
  const output = {
    text: '选一项',
    toolCalls: [
      {
        id: 'card',
        name: 'present_choices',
        arguments: {
          questions: [{ question: 'SYNTH-ATTACHMENT', options: ['一', '二'] }],
        },
      },
    ],
  }
  harness.simulator.overrideNext(202, {
    invocation: { ...invocationOf(base, 202), status: 'succeeded', output },
    traceId: 'trace-refs-choices',
    contractVersion: SIM005_VERSION,
    replayed: false,
  })
  const response = await runAssistant(harness, sc, id, body)
  assert.equal(response.status, 403, response.text)
  assert.doesNotMatch(response.text, /SYNTH-ATTACHMENT/u)
  const accepted = await runAssistant(harness, sc, id, { ...body, idempotencyKey: 'refs-query' })
  assert.equal(accepted.status, 200, accepted.text)
  const payload = JSON.stringify(harness.simulator.requests.at(-1)?.body)
  assert.match(payload, /read_skill_file/u)
  assert.doesNotMatch(payload, /present_choices|set_agent_state/u)
})
