import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adminSqlSelect } from '@optisensus/database'
import {
  createCanvas,
  createTemplate,
  documentWithConfig,
  imageWorkflowsPath,
  workbenchBase,
} from './support/ic-006-image-workflow-support.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'

async function scenario(h: ModelHarness) {
  const sc = await h.newScenario('ic')
  const project = await h.createProject(sc, '原子绑定')
  const template = await createTemplate(h, sc, '合成模板')
  const canvas = await createCanvas(
    h,
    sc,
    '绑定测试',
    documentWithConfig({ profileKey: 'image-default', parameters: {} }),
  )
  const cookie = sc.group.account.cookie
  const path = imageWorkflowsPath(sc, project.id) + '/bindings'
  const body = {
    templateId: template.templateId,
    templateVersion: template.version,
    canvasId: canvas.id,
    nodeId: 'config-node',
    expectedCanvasVersion: canvas.version,
  }
  return {
    sc,
    bind: (session = cookie) => h.request(path, { method: 'POST', cookie: session, body }),
    async read() {
      const list = await h.request(path, { cookie })
      const opened = await h.request(workbenchBase(sc) + '/canvases/' + canvas.id, { cookie })
      assert.equal(list.status, 200)
      assert.equal(opened.status, 200)
      const bindings = (list.body as { bindings: { bindingId: string; canvasVersion: number }[] }).bindings
      const current = (
        opened.body as {
          canvas: {
            version: number
            document: { nodes: { metadata: { imageWorkflowBinding?: { bindingId: string } } }[] }
          }
        }
      ).canvas
      return {
        count: bindings.length,
        version: current.version,
        bound: current.document.nodes[0]!.metadata.imageWorkflowBinding?.bindingId,
        ids: bindings.map((b) => b.bindingId),
      }
    },
  }
}

const interrupt = new URL('./support/ic-006-interrupt-save.mts', import.meta.url)
const unchanged = { count: 0, version: 1, bound: undefined, ids: [] }

async function verifyPrivileges(h: ModelHarness) {
  const rights = await adminSqlSelect(
    h.adminUrl,
    `SELECT has_table_privilege('canvas_app','business.image_workflow_bindings','INSERT') AS canvas_can_bind,
 has_table_privilege('workflows_app','business.canvas_projects','UPDATE') AS workflow_can_save,
 has_function_privilege('canvas_app','business.insert_ic_image_binding(jsonb)','EXECUTE') AS allowed,
 has_function_privilege('workflows_app','business.insert_ic_image_binding(jsonb)','EXECUTE') AS denied`,
  )
  console.log('跨角色权限', rights, '临时端口', new URL(h.base).port, new URL(h.adminUrl).port)
  assert.deepEqual(rights, [
    { canvas_can_bind: false, workflow_can_save: false, allowed: true, denied: false },
  ])
}

async function verifyRejections(h: ModelHarness, state: Awaited<ReturnType<typeof scenario>>) {
  const viewer = await h.addViewer(state.sc)
  const foreign = await h.newScenario('ic')
  const project = await h.createProject(foreign)
  assert.equal((await state.bind(viewer.cookie)).status, 403)
  const patches = [
    { createdByUserId: viewer.userId },
    { createdByUserId: foreign.group.account.userId },
    { projectId: project.id },
    { workspaceId: foreign.group.workspaceId },
    { ownerNamespace: foreign.group.namespace },
    { canvasVersion: 3 },
    { nodeId: 'other' },
    { templateVersion: 2 },
    { templateSnapshotHash: 'changed' },
    { templateSnapshotJson: {} },
    { configJson: {} },
  ]
  h.setEnv({ NODE_OPTIONS: '--import=' + interrupt.href, IC006_MUTATIONS: JSON.stringify(patches) })
  await h.restart()
  for (const patch of patches) {
    const response = await state.bind()
    assert.equal(response.status, 403, Object.keys(patch)[0])
    assert.equal((response.body as { code: string }).code, 'IMAGE_WORKFLOW_BINDING_DENIED')
    assert.deepEqual(await state.read(), unchanged)
  }
  console.log('事务内拒绝并回滚', patches.length, '组，临时端口', new URL(h.base).port)
  h.setEnv({ IC006_MUTATIONS: undefined })
}

test('IC-006 保存前及提交前进程中断重开无孤儿，同版本并发只提交一次', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const state = await scenario(h)
  await verifyPrivileges(h)
  await verifyRejections(h, state)
  h.setEnv({ NODE_OPTIONS: '--import=' + interrupt.href, IC006_INTERRUPT: 'before' })
  await h.restart()
  console.log('中断进程端口', new URL(h.base).port)
  await assert.rejects(state.bind(), TypeError)
  h.setEnv({ IC006_INTERRUPT: undefined })
  await h.restart()
  assert.deepEqual(await state.read(), unchanged)
  console.log('提交前中断端口', new URL(h.base).port)
  await assert.rejects(state.bind(), TypeError)
  h.setEnv({ NODE_OPTIONS: undefined })
  await h.restart()
  assert.match(h.output(), /IC006_TEST_INTERRUPTED_BEFORE_SAVE/u)
  assert.match(h.output(), /IC006_TEST_INTERRUPTED_BEFORE_COMMIT/u)
  console.log('重开端口', new URL(h.base).port)
  const afterFailure = await state.read()
  const member = await h.addMember(state.sc)
  assert.equal((await state.bind(member.cookie)).status, 403)
  assert.deepEqual(await state.read(), unchanged)
  const otherAdmin = await h.addAdmin(state.sc)
  const results = await Promise.all([state.bind(), state.bind(otherAdmin.cookie)])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [201, 412],
  )
  await h.restart()
  assert.equal((await state.bind()).status, 412)
  const afterRetry = await state.read()
  console.log(
    '重启后',
    afterFailure.count,
    afterFailure.version,
    '并发重试后',
    afterRetry.count,
    afterRetry.version,
    '临时端口',
    new URL(h.base).port,
  )
  assert.deepEqual(afterFailure, { count: 0, version: 1, bound: undefined, ids: [] })
  assert.equal(afterRetry.version, 2)
  assert.ok(afterRetry.bound)
  assert.deepEqual(afterRetry.ids, [afterRetry.bound])
})
