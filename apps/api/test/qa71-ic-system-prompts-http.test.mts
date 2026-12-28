import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startModelHarness } from './support/mp-005-harness.mts'
import { harnessAdminRequest } from './support/platform-admin-http.mts'

const path = '/system-prompts'
const defaults = { image: '', video: '', text: '', workflow: '', workflowAgent: '' }

test('QA-AI SH-004 无限画布五项系统提示词默认无覆盖，保存后重启逐字读回', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ic = await harness.newScenario('ic')
  const initial = await harness.api(ic, path)
  assert.equal(initial.status, 200)
  assert.deepEqual(initial.body, { status: 'ok', systemPrompts: defaults })
  const body = {
    image: '  图\n',
    video: '影\r\n片',
    text: '问\t答 ',
    workflow: ' {变量} ',
    workflowAgent: '\n助手🌙  ',
  }
  const saved = await harness.api(ic, path, { method: 'PUT', body })
  assert.equal(saved.status, 200)
  await harness.restart()
  assert.deepEqual((await harness.api(ic, path)).body, { status: 'ok', systemPrompts: body })
})

test('QA-AI SH-004 仅已开通 IC 的管理角色可写，越权及非法字段不改变配置', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ic = await harness.newScenario('ic')
  const other = await harness.newScenario('ic')
  const cy = await harness.newScenario('cy')
  const noIc = { group: { ...cy.group, workbench: 'ic' as const } }
  const body = { ...defaults, text: 'QA71-SYNTHETIC-PROMPT' }
  const put = { method: 'PUT', body }
  assert.equal((await harness.api(ic, path, put)).status, 200)
  const member = await harness.addMember(ic)
  const viewer = await harness.addViewer(ic)
  for (const { cookie } of [member, viewer]) {
    assert.deepEqual((await harness.api(ic, path, { cookie })).body, { status: 'ok', systemPrompts: body })
    assert.equal((await harness.api(ic, path, { ...put, cookie, body: defaults })).status, 403)
  }
  for (const target of [cy, noIc]) {
    assert.equal((await harness.api(target, path)).status, 403)
    assert.equal((await harness.api(target, path, put)).status, 403)
  }
  const cookie = other.group.account.cookie
  assert.equal((await harness.api(ic, path, { cookie })).status, 403)
  assert.equal((await harness.api(ic, path, { ...put, cookie })).status, 403)
  assert.deepEqual((await harness.api(other, path)).body, { status: 'ok', systemPrompts: defaults })
  for (const invalid of [
    { text: '' },
    { ...defaults, image: 42 },
    { ...defaults, systemPrompt: 'local' },
    { ...defaults, ownerNamespace: other.group.namespace },
    { ...defaults, text: '\0' },
  ]) {
    assert.equal((await harness.api(ic, path, { ...put, body: invalid })).status, 400)
  }
  assert.deepEqual((await harness.api(ic, path)).body, { status: 'ok', systemPrompts: body })
  const state = await harnessAdminRequest(harness, `/v1/workspaces/${ic.group.workspaceId}/roles`)
  assert.equal(state.status, 200, state.text)
  const opening = (
    state.body as { workbenches: { workbench: string; entitlementId: string }[] }
  ).workbenches.find((item) => item.workbench === 'ic')
  assert.ok(opening)
  const promoted = await harnessAdminRequest(harness, `/v1/workspaces/${ic.group.workspaceId}/roles/assign`, {
    method: 'POST',
    body: { workbench: 'ic', entitlementId: opening.entitlementId, userId: member.userId, role: 'admin' },
  })
  assert.equal(promoted.status, 200, promoted.text)
  const cleared = await harness.api(ic, path, {
    ...put,
    cookie: member.cookie,
    body: { ...defaults, text: ' \n\t ', workflowAgent: '  ' },
  })
  assert.equal(cleared.status, 200)
  assert.deepEqual((await harness.api(ic, path)).body, { status: 'ok', systemPrompts: defaults })
  assert.ok(!harness.output().includes(body.text))
})
