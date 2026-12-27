import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  overwriteCanvasName,
  invalidateTitleReceipt,
  overwriteChangeOperations,
} from '../../../../infrastructure/database/support/canvas-assistant-probe.mts'
import { connectGeneratedClient } from '@optisensus/database'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'
import type { ApiResponse } from './identity-http-client.mts'
import {
  apiCall,
  assistantPath,
  canvasBase,
  canvasDoc,
  confirmChange,
  undoChange,
  rejectChange,
  listChanges,
  openAssistantCanvas,
  assertAssistantError,
  mcpCall,
  rpc,
} from './canvas-assistant-http.mts'

type Fixture = { id: string; grantId: string; token: string }
type Call = { name: string; arguments: Record<string, unknown> }
type Suite = {
  h: ModelHarness
  sc: ModelScenario
  setup: (tools: string[], nodes: string[], document: ReturnType<typeof canvasDoc>) => Promise<Fixture>
  write: (fixture: Fixture, calls: Call[]) => Promise<ApiResponse>
}
type Change = { id: string; operations: { suggestedProjectTitle?: string }[] }
const script = {
  name: 'create_primary_script_node',
  arguments: { title: '稿件', content: '初稿内容', projectTitle: '雪夜' },
}
const edit = { name: 'update_text_node', arguments: { nodeId: 'text-1', title: '先改标题' } }
const adopt = { adoptSuggestedTitle: true }
async function scenario({ h, sc, setup, write }: Suite) {
  const doc = canvasDoc()
  doc.autoTitlePending = true
  const f = await setup([script.name, edit.name], ['text-1'], doc)
  const open = () => openAssistantCanvas(h, sc, f.id)
  const confirm = (id: string, body: Record<string, unknown> = adopt) => confirmChange(h, sc, f.id, id, body)
  const propose = async (...calls: Call[]) => {
    const result = await write(f, calls)
    assert.equal(result.status, 200, result.text)
    return (result.body as { change: Change }).change
  }
  const undo = (id: string) => undoChange(h, sc, f.id, id)
  return { f, open, confirm, propose, undo }
}

export function registerTitleTests(s: Suite) {
  const { h, sc } = s
  test('IC-010 仅本人显式采纳已绑定首稿建议，确认和撤销各递增一次版本', async () => {
    const { f, open, propose, confirm, undo } = await scenario(s)
    const before = await open()
    const change = await propose(script, edit)
    assert.equal(change.operations[0]!.suggestedProjectTitle, '雪夜')
    const stored = (await listChanges(h, sc, f.id))[0] as Change
    assert.equal(stored.operations[0]!.suggestedProjectTitle, '雪夜')
    assert.deepEqual(await open(), before)
    const applied = await confirm(change.id, { ...adopt, expectedVersion: 1 })
    assert.equal(applied.status, 200, applied.text)
    const saved = await open()
    assert.equal(saved.name, '雪夜')
    assert.equal(saved.document.nodes.length, 3)
    assert.equal(saved.document.autoTitlePending, false)
    assert.equal(saved.version, 2)
    assert.equal((await confirm(change.id)).status, 409)
    assert.equal((await undo(change.id)).status, 200)
    const restored = await open()
    assert.equal(restored.name, before.name)
    assert.deepEqual(restored.document, before.document)
    assert.equal(restored.version, 3)
  })
  test('IC-010 普通先写消耗待命名，拒绝不消耗，撤销恢复，前置写和后续主稿均无采纳权', async () => {
    const { f, open, propose, confirm, undo } = await scenario(s)
    const mixed = await propose(edit, script)
    assert.ok(mixed.operations.every((op) => op.suggestedProjectTitle === undefined))
    assertAssistantError(await confirm(mixed.id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal((await rejectChange(h, sc, f.id, mixed.id)).status, 200)
    assert.equal((await open()).document.autoTitlePending, true)
    const first = await propose(edit)
    assert.equal((await confirm(first.id, {})).status, 200)
    assert.equal((await open()).document.autoTitlePending, false)
    const late = await propose(script)
    assert.equal(late.operations[0]?.suggestedProjectTitle, undefined)
    assertAssistantError(await confirm(late.id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal((await undo(first.id)).status, 200)
    assert.equal((await open()).document.autoTitlePending, true)
    const again = await propose(script, script)
    assert.deepEqual(
      again.operations.map((op) => op.suggestedProjectTitle),
      ['雪夜', undefined],
    )
    const original = (await open()).name
    assert.equal((await confirm(again.id, {})).status, 200)
    assert.equal((await open()).name, original)
    assert.equal((await open()).document.autoTitlePending, false)
  })
  registerTitleDenials(s)
  registerManualNaming(s)
  registerTitleIntegrity(s)
  registerUndoIntegrity(s)
}

function registerManualNaming(s: Suite) {
  const { h, sc } = s
  test('IC-010 手动命名使旧提案过期，显式名称不得被重新采纳覆盖', async () => {
    const { f, open, propose, confirm } = await scenario(s)
    const stale = await propose(script)
    const renamed = await apiCall(h, sc, canvasBase(sc.group, f.id), {
      method: 'PATCH',
      body: { expectedVersion: 1, name: '手动名称' },
    })
    assert.equal(renamed.status, 200, renamed.text)
    assertAssistantError(await confirm(stale.id), 409, 'ASSISTANT_CHANGE_STALE')
    const next = await propose(script)
    assert.equal(next.operations[0]?.suggestedProjectTitle, undefined)
    assertAssistantError(await confirm(next.id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal((await open()).name, '手动名称')
    assert.equal((await open()).version, 2)
  })
  test('IC-010 手动命名后提交旧文档不能重新开启自动命名', async () => {
    const { f, open, propose, confirm } = await scenario(s)
    const { document } = await open()
    assert.equal(document.autoTitlePending, true)
    const path = canvasBase(sc.group, f.id)
    const result = await apiCall(h, sc, path, {
      method: 'PATCH',
      body: { expectedVersion: 1, name: '保留名称' },
    })
    assert.equal(result.status, 200, result.text)
    const saved = await apiCall(h, sc, path + '/document', {
      method: 'PUT',
      body: { expectedVersion: 2, document },
    })
    assert.equal(saved.status, 200, saved.text)
    assert.equal((await open()).document.autoTitlePending, false)
    const next = await propose(script)
    assert.equal(next.operations[0]?.suggestedProjectTitle, undefined)
    assertAssistantError(await confirm(next.id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal((await open()).name, '保留名称')
  })
}

function registerTitleIntegrity(s: Suite) {
  const { h } = s
  test('IC-010 同版本原名被替换时不能采纳旧建议，待确认文档不变', async () => {
    const { f, open, propose, confirm } = await scenario(s)
    const change = await propose(script)
    const db = await connectGeneratedClient('business', h.adminUrl)
    try {
      assert.equal(await overwriteCanvasName(db, f.id, '其他名称'), 1)
      const before = await open()
      assert.equal(before.version, 1)
      assertAssistantError(await confirm(change.id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
      assert.deepEqual(await open(), before)
    } finally {
      await db.$disconnect()
    }
  })
  test('IC-010 并发采纳只能应用一份，撤销一次完整恢复', async () => {
    const { open, propose, confirm, undo } = await scenario(s)
    const initial = await open()
    const { id } = await propose(script)
    const statuses = await Promise.all([confirm(id), confirm(id)])
    assert.deepEqual(
      statuses.map((item) => item.status).sort((a, b) => a - b),
      [200, 409],
    )
    assert.equal((await open()).version, 2)
    assert.equal((await undo(id)).status, 200)
    const restored = await open()
    assert.equal(restored.name, initial.name)
    assert.deepEqual(restored.document, initial.document)
    assert.equal(restored.version, 3)
  })
}
function registerUndoIntegrity(s: Suite) {
  const { h } = s
  test('IC-010 采纳后同版本标题漂移或缺失命名回执，撤销不部分写入', async () => {
    const { f, open, propose, confirm, undo } = await scenario(s)
    const { id } = await propose(script)
    assert.equal((await confirm(id)).status, 200)
    const applied = await open()
    const db = await connectGeneratedClient('business', h.adminUrl)
    try {
      assert.equal(await overwriteCanvasName(db, f.id, '外部变化'), 1)
      const drift = await open()
      assert.equal(drift.name, '外部变化')
      assert.deepEqual(drift.document, applied.document)
      assertAssistantError(await undo(id), 409, 'ASSISTANT_CHANGE_STALE')
      assert.deepEqual(await open(), drift)
      assert.equal(await overwriteCanvasName(db, f.id, applied.name), 1)
      const beforeUndo = await open()
      assert.equal(beforeUndo.name, applied.name)
      assert.equal(await invalidateTitleReceipt(db, id), 1)
      assertAssistantError(await undo(id), 409, 'ASSISTANT_CHANGE_STALE')
      assert.deepEqual(await open(), beforeUndo)
    } finally {
      await db.$disconnect()
    }
  })
  test('IC-010 采纳后操作建议被删除，撤销不能只回退文档', async () => {
    const { open, propose, confirm, undo } = await scenario(s)
    const { id } = await propose(script)
    assert.equal((await confirm(id)).status, 200)
    const saved = await open()
    const db = await connectGeneratedClient('business', h.adminUrl)
    try {
      assert.equal(await overwriteChangeOperations(db, id, []), 1)
      assertAssistantError(await undo(id), 409, 'ASSISTANT_CHANGE_STALE')
      assert.deepEqual(await open(), saved)
    } finally {
      await db.$disconnect()
    }
  })
}

function registerTitleDenials(s: Suite) {
  const { h, sc } = s
  test('IC-010 确认只接受字面 true，撤销和拒绝接口不接受采纳开关', async () => {
    const { f, open, propose, confirm } = await scenario(s)
    const before = await open()
    const { id } = await propose(script)
    for (const body of [
      { adoptSuggestedTitle: false },
      { adoptSuggestedTitle: 'true' },
      { ...adopt, name: '任意' },
      { ...adopt, suggestedProjectTitle: '伪造' },
      { ...adopt, expectedVersion: 0 },
    ]) {
      assertAssistantError(await confirm(id, body), 400, 'INVALID_ASSISTANT_INPUT')
    }
    for (const verb of ['reject', 'undo']) {
      const result = await apiCall(h, sc, assistantPath(sc.group, f.id, '/changes/' + id + '/' + verb), {
        method: 'POST',
        body: adopt,
      })
      assertAssistantError(result, 400, 'INVALID_ASSISTANT_INPUT')
    }
    assert.deepEqual(await open(), before)
  })
  test('IC-010 独立 MCP 主稿提案没有项目命名权限', async () => {
    const { f, open, confirm } = await scenario(s)
    const before = await open()
    const result = await mcpCall(h, rpc('tools/call', script), f.token)
    const { change } = (result.body as { result: { structuredContent: { change: Change } } }).result
      .structuredContent
    assert.equal(change.operations[0]?.suggestedProjectTitle, undefined)
    assertAssistantError(await confirm(change.id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.deepEqual(await open(), before)
    assert.equal((await confirm(change.id, {})).status, 200)
    assert.equal((await open()).name, before.name)
  })
  test('IC-010 服务端操作标题被替换时拒绝采纳，不落库', async () => {
    const { open, propose, confirm } = await scenario(s)
    const before = await open()
    const { id, operations } = await propose(script)
    const db = await connectGeneratedClient('business', h.adminUrl)
    try {
      const forged = [{ ...operations[0], suggestedProjectTitle: '替换名称' }]
      assert.equal(await overwriteChangeOperations(db, id, forged), 1)
      assertAssistantError(await confirm(id), 403, 'ASSISTANT_TARGET_FORBIDDEN')
      assert.deepEqual(await open(), before)
    } finally {
      await db.$disconnect()
    }
  })
}
