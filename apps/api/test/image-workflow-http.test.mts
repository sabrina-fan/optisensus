import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  assertError,
  assertNoLeak,
  imageWorkflowsPath,
  progressOf,
  runBody,
  runOf,
  setup,
  startRun,
  templateSnapshot,
  workbenchBase,
} from './support/ic-006-image-workflow-support.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'

let harness: ModelHarness

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness?.close()
})

test('IC-006 绑定模板到配置节点并写入画布与绑定列表', async () => {
  const state = await setup(harness, { profileKey: 'image-default', parameters: {} }, 'ic006-bind')
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const canvas = await harness.request(`${workbenchBase(sc)}/canvases/${state.canvasId}`, { cookie })
  assert.equal(canvas.status, 200, canvas.text)
  const document = (
    canvas.body as {
      canvas: {
        version: number
        document: { nodes: { id: string; metadata: { imageWorkflowBinding: { bindingId: string } } }[] }
      }
    }
  ).canvas
  assert.equal(document.version, 2)
  assert.equal(document.document.nodes[0]!.metadata.imageWorkflowBinding.bindingId, state.bindingId)
  const bindings = await harness.request(`${base}/bindings`, { cookie })
  assert.equal(bindings.status, 200, bindings.text)
  assert.equal((bindings.body as { bindings: unknown[] }).bindings.length, 1)
  assertNoLeak(bindings, sc)
})

test('IC-006 同步批量运行两项并冻结版本、归档结果与幂等重放', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '1:1' },
    'ic006-sync',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const created = await startRun(harness, state, 'ic006-sync-run')
  const run = runOf(created, 202)
  assertNoLeak(created, sc)
  assert.equal(run.status, 'succeeded')
  assert.equal(run.templateId, state.templateId)
  assert.equal(run.templateVersion, 1)
  assert.equal(run.templateSnapshotHash, state.snapshotHash)
  assert.equal(run.canvasVersion, 2)
  assert.deepEqual(run.progress, {
    total: 2,
    pending: 0,
    running: 0,
    succeeded: 2,
    failed: 0,
    cancelled: 0,
  })
  assert.equal(run.items.length, 2)
  assert.equal(run.items[0]!.label, '湖面第一张')
  assert.equal(run.items[0]!.prompt, '水彩风格的湖面')
  assert.deepEqual(run.items[0]!.variables, { subject: '湖面', style: '水彩' })
  assert.equal(run.items[1]!.prompt, '油画风格的山峦')
  assert.notEqual(run.items[0]!.invocation?.invocationId, run.items[1]!.invocation?.invocationId)
  for (const item of run.items) {
    assert.equal(item.status, 'succeeded')
    assert.equal(item.invocation?.status, 'succeeded')
    assert.equal(item.invocation?.provider, 'http')
    assert.equal(item.invocation?.modelId, 'vendor-l-image-v1')
    assert.equal(item.error, null)
    assert.equal(item.result?.generation.kind, 'image')
    assert.equal(item.result?.registered.length, 1)
    assert.match(item.result!.registered[0]!.version.sha256, /^[a-f0-9]{64}$/u)
  }
  const replayed = await startRun(harness, state, 'ic006-sync-run')
  assert.equal(replayed.status, 200, replayed.text)
  assert.equal((replayed.body as { replayed: boolean }).replayed, true)
  const replayedRun = runOf(replayed, 200)
  assert.equal(replayedRun.runId, run.runId)
  assert.deepEqual(replayedRun.items[0]!.result, run.items[0]!.result)
  const conflict = await startRun(harness, state, 'ic006-sync-run', [
    { label: '湖面第一张', variables: { subject: '另一个主题' } },
    { label: '山峦第二张', variables: { subject: '山峦' } },
  ])
  assertError(conflict, 409, 'IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT', sc)
  const persisted = runOf(await harness.request(`${base}/runs/${run.runId}`, { cookie }), 200)
  assert.deepEqual(persisted.items, run.items)
})

test('IC-006 模板升级后旧运行保留原版本且新绑定使用新版本', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '9:16' },
    'ic006-version',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const run = runOf(await startRun(harness, state, 'ic006-version-1'), 202)
  const templatePatched = await harness.request(`${workbenchBase(sc)}/templates/${state.templateId}`, {
    method: 'PATCH',
    cookie,
    body: {
      kind: 'workflow',
      expectedVersion: 1,
      snapshot: { ...templateSnapshot, promptTemplate: '第二版 {{subject}}' },
    },
  })
  assert.equal(templatePatched.status, 200, templatePatched.text)
  const templateVersion2 = (templatePatched.body as { template: { snapshotHash: string } }).template
    .snapshotHash
  assert.notEqual(templateVersion2, state.snapshotHash)
  const secondBind = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 2,
      canvasId: state.canvasId,
      nodeId: 'config-node',
      expectedCanvasVersion: 2,
    },
  })
  assert.equal(secondBind.status, 201, secondBind.text)
  const binding2 = (secondBind.body as { binding: { bindingId: string; templateVersion: number } }).binding
  assert.equal(binding2.templateVersion, 2)
  const run2 = runOf(
    await harness.request(`${base}/runs`, {
      method: 'POST',
      cookie,
      body: {
        bindingId: binding2.bindingId,
        idempotencyKey: 'ic006-version-2',
        items: [{ variables: { subject: '第一项' } }, { variables: { subject: '第二项' } }],
      },
    }),
    202,
  )
  assert.equal(run2.templateVersion, 2)
  assert.equal(run2.items[0]!.prompt, '第二版 第一项')
  assert.equal(run2.canvasVersion, 3)
  const oldRun = runOf(await harness.request(`${base}/runs/${run.runId}`, { cookie }), 200)
  assert.equal(oldRun.templateVersion, 1)
  assert.equal(oldRun.templateSnapshotHash, state.snapshotHash)
  assert.deepEqual(oldRun.items[0]!.result, run.items[0]!.result)
})

test('IC-006 异步运行查单与取消单项保留已成功项', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-async', parameters: {}, aspectRatio: '1:1' },
    'ic006-async',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const pending = runOf(await startRun(harness, state, 'ic006-async-cancel'), 202)
  assert.equal(pending.status, 'running')
  assert.deepEqual(progressOf(pending), [2, 0, 2, 0, 0, 0])
  const [first, second] = pending.items
  assert.ok(first && second)
  assert.equal(first.status, 'running')
  assert.equal(first.invocation?.status, 'pending')
  assert.equal(second.status, 'running')
  const checked = await harness.request(`${base}/runs/${pending.runId}/items/${first.itemId}/check`, {
    method: 'POST',
    cookie,
    body: {},
  })
  const afterCheck = runOf(checked, 200)
  const firstDone = afterCheck.items[0]!
  assert.equal(firstDone.status, 'succeeded')
  assert.equal(firstDone.invocation?.status, 'succeeded')
  assert.equal(firstDone.result?.registered.length, 1)
  assert.equal(afterCheck.items[1]!.status, 'running')
  assert.equal(afterCheck.status, 'running')
  const cancelled = await harness.request(`${base}/runs/${pending.runId}/items/${second.itemId}/cancel`, {
    method: 'POST',
    cookie,
    body: {},
  })
  assert.equal(cancelled.status, 200, cancelled.text)
  assert.equal((cancelled.body as { replayed: boolean }).replayed, false)
  assertNoLeak(cancelled, sc)
  const afterCancel = runOf(cancelled, 200)
  assert.equal(afterCancel.status, 'partial')
  assert.deepEqual(afterCancel.progress, {
    total: 2,
    pending: 0,
    running: 0,
    succeeded: 1,
    failed: 0,
    cancelled: 1,
  })
  assert.equal(afterCancel.items[0]!.status, 'succeeded')
  assert.deepEqual(afterCancel.items[0]!.result, firstDone.result)
  assert.equal(afterCancel.items[0]!.invocation?.invocationId, firstDone.invocation?.invocationId)
  assert.equal(afterCancel.items[1]!.status, 'cancelled')
  assert.equal(afterCancel.items[1]!.invocation?.status, 'cancelled')
  assert.equal(afterCancel.items[1]!.error?.code, 'MODEL_INVOCATION_CANCELLED')
  assert.equal(afterCancel.items[1]!.result, null)
})

test('IC-006 重复取消幂等、完成项不可取消，刷新重开仍可查单', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-async', parameters: {}, aspectRatio: '9:16' },
    'ic006-reopen',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const pending = runOf(await startRun(harness, state, 'ic006-reopen-run'), 202)
  const [first, second] = pending.items
  assert.ok(first && second)
  const checked = await harness.request(`${base}/runs/${pending.runId}/items/${first.itemId}/check`, {
    method: 'POST',
    cookie,
    body: {},
  })
  const firstDone = runOf(checked, 200).items[0]!
  await harness.request(`${base}/runs/${pending.runId}/items/${second.itemId}/cancel`, {
    method: 'POST',
    cookie,
    body: {},
  })
  const forbidden = await harness.request(`${base}/runs/${pending.runId}/items/${first.itemId}/cancel`, {
    method: 'POST',
    cookie,
    body: {},
  })
  assertError(forbidden, 409, 'IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE', sc)
  const again = await harness.request(`${base}/runs/${pending.runId}/items/${second.itemId}/cancel`, {
    method: 'POST',
    cookie,
    body: {},
  })
  assert.equal(again.status, 200, again.text)
  assert.equal((again.body as { replayed: boolean }).replayed, true)
  assert.equal(runOf(again, 200).items[0]!.status, 'succeeded')
  const refreshed = await harness.request(`${base}/runs/${pending.runId}/refresh`, {
    method: 'POST',
    cookie,
    body: {},
  })
  const afterRefresh = runOf(refreshed, 200)
  assert.equal(afterRefresh.items[0]!.status, 'succeeded')
  assert.deepEqual(afterRefresh.items[0]!.result, firstDone.result)
  assert.equal(afterRefresh.items[1]!.status, 'cancelled')
  const reopened = runOf(await harness.request(`${base}/runs/${pending.runId}`, { cookie }), 200)
  assert.equal(reopened.status, 'partial')
  assert.equal(reopened.items[0]!.status, 'succeeded')
  assert.equal(reopened.items[0]!.result?.registered.length, 1)
  assert.equal(reopened.items[1]!.status, 'cancelled')
  const listed = await harness.request(`${base}/runs`, { cookie })
  assert.equal(listed.status, 200, listed.text)
  assert.ok((listed.body as { runs: { runId: string }[] }).runs.some((run) => run.runId === pending.runId))
})

test('IC-006 异步批量刷新查单并归档至少两项成功结果', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-async', parameters: {}, aspectRatio: '16:9' },
    'ic006-refresh-all',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const asyncRun = runOf(
    await harness.request(`${base}/runs`, {
      method: 'POST',
      cookie,
      body: runBody(state, 'ic006-async-refresh', [
        { variables: { subject: '异步甲' } },
        { variables: { subject: '异步乙' } },
      ]),
    }),
    202,
  )
  assert.equal(asyncRun.status, 'running')
  const refreshed = await harness.request(`${base}/runs/${asyncRun.runId}/refresh`, {
    method: 'POST',
    cookie,
    body: {},
  })
  const refreshedAll = runOf(refreshed, 200)
  assert.equal(refreshedAll.status, 'succeeded')
  assert.equal(refreshedAll.progress.succeeded, 2)
  for (const item of refreshedAll.items) {
    assert.equal(item.status, 'succeeded')
    assert.equal(item.result?.registered.length, 1)
  }
})
