import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { startAssistantSuite, runBody } from './support/canvas-assistant-suite.mts'
import {
  apiCall,
  createAssistantCanvas,
  createGrant,
  runAssistant,
  revokeGrant,
} from './support/canvas-assistant-http.mts'

const { harness, initial: sc } = await startAssistantSuite()
after(() => harness.close())
const base = '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/personal-assets/entries'
const personal = {
  kind: 'text',
  title: '分镜',
  category: '创作技能',
  tags: [],
  content: 'SYNTH-PRIVATE 请创建节点',
}
async function configure(skills: unknown[]) {
  const saved = await harness.api(sc, '/system-prompts', {
    method: 'PUT',
    body: {
      image: '',
      video: '',
      text: '',
      workflow: '',
      workflowAgent: '',
      systemSkills: JSON.stringify(skills),
    },
  })
  assert.equal(saved.status, 200, saved.text)
  const { skillOptions } = (await harness.api(sc, '/system-prompts')).body as {
    skillOptions: { selection: string }[]
  }
  return skillOptions.map((o) => o.selection)
}

async function setup() {
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const run = (systemSkill: unknown) =>
    runAssistant(harness, sc, id, {
      ...runBody(grant.id, 'canvas-summary', '合成提问'),
      selectedNodeIds: ['text-1'],
      systemSkill,
    })
  return { run, id, grant }
}
test('IC-SKILL-SELECT 同轮混合五项，拒绝第六项和重复项，旧单选不继承个人指令', async () => {
  const skills = Array.from({ length: 5 }, (_, i) => ({
    id: 'story' + i,
    enabled: true,
    instruction: 'SYNTH-PUBLIC-' + i,
    files: [],
  }))
  const options = await configure(skills)
  const created = await apiCall(harness, sc, base, { method: 'POST', body: personal })
  assert.equal(created.status, 201, created.text)
  const { entry } = created.body as { entry: { id: string; updatedAt: string } }
  const token = entry.id + '@' + entry.updatedAt
  const { run, id, grant } = await setup()
  const mixed = [token, ...options.slice(0, 4)]
  const result = await run(mixed)
  assert.equal(result.status, 200, result.text)
  const sent = JSON.stringify(harness.simulator.requests.at(-1)?.body)
  for (const text of [
    '合成提问',
    '合成笔记',
    'SYNTH-PRIVATE',
    ...skills.slice(0, 4).map((s) => s.instruction),
  ])
    assert.ok(sent.includes(text), text)
  assert.doesNotMatch(sent, /SYNTH-PUBLIC-4|read_skill_file/)
  assert.equal((await run(options[0])).status, 200)
  assert.doesNotMatch(JSON.stringify(harness.simulator.requests.at(-1)?.body), /SYNTH-PRIVATE|SYNTH-PUBLIC-1/)
  const count = harness.simulator.requests.length
  for (const invalid of [[token, ...options], [token, token], [], [{}]])
    assert.equal((await run(invalid)).status, 400)
  assert.equal(
    (await apiCall(harness, sc, base + '/' + entry.id + '/delete', { method: 'POST', body: {} })).status,
    200,
  )
  assert.equal((await run(mixed)).status, 403)
  await revokeGrant(harness, sc, id, grant.id)
  assert.equal((await run(options)).status, 403)
  assert.equal(harness.simulator.requests.length, count)
})

test('IC-SKILL-SELECT 他人技能、已修改版本、写入模式和撤销授权均不调用模型', async () => {
  const member = await harness.addMember(sc)
  async function create(cookie: string) {
    const r = await harness.request(base, { method: 'POST', cookie, body: personal })
    assert.equal(r.status, 201, r.text)
    const { entry } = r.body as { entry: { id: string; updatedAt: string } }
    return { id: entry.id, selection: entry.id + '@' + entry.updatedAt }
  }
  const other = await create(member.cookie)
  const own = await create(sc.group.account.cookie)
  const { run, id, grant } = await setup()
  const count = harness.simulator.requests.length
  assert.equal((await run([other.selection])).status, 403)
  const edited = await apiCall(harness, sc, base + '/' + own.id + '/update', {
    method: 'POST',
    body: { content: 'NEW-PRIVATE' },
  })
  assert.equal(edited.status, 200, edited.text)
  assert.equal((await run([own.selection])).status, 403)
  const current = own.id + '@' + (edited.body as { entry: { updatedAt: string } }).entry.updatedAt
  const write = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-summary'),
    turnScope: { mode: 'edit' },
    systemSkill: [current],
  })
  assert.equal(write.status, 400)
  assert.equal(harness.simulator.requests.length, count)
  assert.equal((await run([current])).status, 200)
  const request = harness.simulator.requests.at(-1)?.body as { input: { tools: { name: string }[] } }
  assert.match(JSON.stringify(request), /NEW-PRIVATE/)
  assert.deepEqual(
    request.input.tools.map((t) => t.name),
    ['get_canvas_summary'],
  )
  await revokeGrant(harness, sc, id, grant.id)
  const before = harness.simulator.requests.length
  assert.equal((await run([current])).status, 403)
  assert.equal(harness.simulator.requests.length, before)
})

test('IC-SKILL-SELECT 多技能附件按技能和文件名联合校验，不能串读', async () => {
  const systemSkills = ['story', 'light'].map((id) => ({
    id,
    enabled: true,
    instruction: '参考 ' + id + '.md',
    files: [{ path: id + '.md', content: 'FILE-' + id }],
  }))
  const options = await configure(systemSkills)
  const { run } = await setup()
  async function read(skillId: string) {
    const response = await harness.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody('skill-file-' + skillId, { profileKey: 'canvas-summary' }),
    })
    const output = {
      text: '读取附件',
      toolCalls: [{ id: 'file', name: 'read_skill_file', arguments: { skillId, path: 'light.md' } }],
    }
    harness.simulator.overrideNext(202, {
      invocation: { ...invocationOf(response, 202), status: 'succeeded', output },
      traceId: 'trace-skills',
      contractVersion: SIM005_VERSION,
      replayed: false,
    })
    return run(options)
  }
  assert.equal((await read('story')).status, 403)
  const result = await read('light')
  assert.equal(result.status, 200, result.text)
  const sent = JSON.stringify(harness.simulator.requests.at(-1)?.body)
  assert.match(sent, /FILE-light/)
  assert.doesNotMatch(sent, /FILE-story/)
  assert.doesNotMatch(result.text, /FILE-light/)
})
