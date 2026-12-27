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
    bind: () => h.request(path, { method: 'POST', cookie, body }),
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

test('IC-006 保存前进程中断时重开无孤儿，同版本并发只提交一次', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const state = await scenario(h)
  const rights = await adminSqlSelect(
    h.adminUrl,
    `SELECT has_table_privilege('canvas_app','business.image_workflow_bindings','INSERT') AS canvas_can_bind,
 has_table_privilege('workflows_app','business.canvas_projects','UPDATE') AS workflow_can_save`,
  )
  console.log('跨角色权限', rights, '临时端口', new URL(h.base).port, new URL(h.adminUrl).port)
  const interrupt = new URL('./support/ic-006-interrupt-save.mts', import.meta.url)
  h.setEnv({ NODE_OPTIONS: '--import=' + interrupt.href })
  await h.restart()
  console.log('中断进程端口', new URL(h.base).port)
  await assert.rejects(state.bind(), TypeError)
  h.setEnv({ NODE_OPTIONS: undefined })
  await h.restart()
  assert.match(h.output(), /IC006_TEST_INTERRUPTED_BEFORE_SAVE/u)
  console.log('重开端口', new URL(h.base).port)
  const afterFailure = await state.read()
  const results = await Promise.all([state.bind(), state.bind()])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [201, 412],
  )
  await h.restart()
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
