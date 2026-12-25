import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  assertError,
  assertNoLeak,
  createCanvas,
  createTemplate,
  documentWithConfig,
  imageWorkflowsPath,
  runBody,
  runOf,
  setup,
  startRun,
} from './support/ic-006-image-workflow-support.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'

let harness: ModelHarness

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness?.close()
})

test('IC-006 绑定拒绝非法配置与非法模板', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '16:9' },
    'ic006-guards-config',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const template = await createTemplate(harness, sc, '非法模板', {
    schema: 'optisensus.other/v1',
    variables: [],
    promptTemplate: 'x',
  })
  const invalidCanvas = await createCanvas(
    harness,
    sc,
    '非法配置画布',
    documentWithConfig({ profileKey: 'image-default', provider: 'vendor' }),
  )
  const invalidConfig = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 1,
      canvasId: invalidCanvas.id,
      nodeId: 'config-node',
      expectedCanvasVersion: 1,
    },
  })
  assertError(invalidConfig, 422, 'IMAGE_WORKFLOW_CONFIG_INVALID', sc)
  const invalidTemplate = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: template.templateId,
      templateVersion: 1,
      canvasId: state.canvasId,
      nodeId: 'config-node',
      expectedCanvasVersion: 2,
    },
  })
  assertError(invalidTemplate, 422, 'IMAGE_WORKFLOW_TEMPLATE_INVALID', sc)
})

test('IC-006 绑定拒绝缺失节点与非配置节点', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '16:9' },
    'ic006-guards-node',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const missingNode = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 1,
      canvasId: state.canvasId,
      nodeId: 'missing-node',
      expectedCanvasVersion: 2,
    },
  })
  assertError(missingNode, 404, 'IMAGE_WORKFLOW_NODE_NOT_FOUND', sc)
  const textCanvas = await createCanvas(
    harness,
    sc,
    '文本节点画布',
    documentWithConfig({ profileKey: 'image-default' }, 'text-node', 'text'),
  )
  const notConfig = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 1,
      canvasId: textCanvas.id,
      nodeId: 'text-node',
      expectedCanvasVersion: 1,
    },
  })
  assertError(notConfig, 422, 'IMAGE_WORKFLOW_NODE_NOT_CONFIG', sc)
})

test('IC-006 绑定拒绝过期画布版本与篡改字段且不留绑定记录', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '16:9' },
    'ic006-version-guard',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const staleVersion = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 1,
      canvasId: state.canvasId,
      nodeId: 'config-node',
      expectedCanvasVersion: 1,
    },
  })
  assertError(staleVersion, 412, 'CANVAS_VERSION_CONFLICT', sc)
  const tampered = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 1,
      canvasId: state.canvasId,
      nodeId: 'config-node',
      expectedCanvasVersion: 2,
      ownerNamespace: sc.group.namespace,
    },
  })
  assertError(tampered, 400, 'INVALID_IMAGE_WORKFLOW_INPUT', sc)
  const listAfter = await harness.request(`${base}/bindings`, { cookie })
  assert.equal(listAfter.status, 200, listAfter.text)
  assert.equal((listAfter.body as { bindings: unknown[] }).bindings.length, 1)
})

test('IC-006 运行拒绝不足两项、未知变量、缺失必填与篡改字段', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '16:9' },
    'ic006-run-guard',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const singleItem = await harness.request(`${base}/runs`, {
    method: 'POST',
    cookie,
    body: runBody(state, 'ic006-too-few', [{ variables: { subject: '唯一' } }]),
  })
  assertError(singleItem, 400, 'INVALID_IMAGE_WORKFLOW_INPUT', sc)
  const badVariables = await harness.request(`${base}/runs`, {
    method: 'POST',
    cookie,
    body: runBody(state, 'ic006-bad-vars', [
      { variables: { subject: '甲' } },
      { variables: { subject: '乙', unknown: 'x' } },
    ]),
  })
  assertError(badVariables, 422, 'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', sc)
  const missingVariable = await harness.request(`${base}/runs`, {
    method: 'POST',
    cookie,
    body: runBody(state, 'ic006-missing-var', [{ variables: { subject: '甲' } }, { variables: {} }]),
  })
  assertError(missingVariable, 422, 'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', sc)
  const tampered = await harness.request(`${base}/runs`, {
    method: 'POST',
    cookie,
    body: { ...runBody(state, 'ic006-tampered'), createdByUserId: 'forged' },
  })
  assertError(tampered, 400, 'INVALID_IMAGE_WORKFLOW_INPUT', sc)
  const runsBefore = await harness.request(`${base}/runs`, { cookie })
  assert.equal(runsBefore.status, 200, runsBefore.text)
  assert.equal((runsBefore.body as { runs: unknown[] }).runs.length, 0)
})

test('IC-006 跨项目、错误工作台与匿名访问保持隔离', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '1:1' },
    'ic006-isolation',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const cookie = sc.group.account.cookie
  const run = runOf(await startRun(harness, state, 'ic006-isolation-run'), 202)
  const otherProject = await harness.createProject(sc, '另一个图片项目')
  const otherBase = imageWorkflowsPath(sc, otherProject.id)
  const crossProject = await harness.request(`${otherBase}/runs/${run.runId}`, { cookie })
  assertError(crossProject, 404, 'IMAGE_WORKFLOW_RUN_NOT_FOUND', sc)
  const crossBinding = await harness.request(`${otherBase}/runs`, {
    method: 'POST',
    cookie,
    body: { ...runBody(state, 'ic006-cross-binding'), bindingId: state.bindingId },
  })
  assertError(crossBinding, 404, 'IMAGE_WORKFLOW_BINDING_NOT_FOUND', sc)
  const wrongWorkbench = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/cy/projects/${projectId}/image-workflows/bindings`,
    { cookie },
  )
  assert.equal(wrongWorkbench.status, 403)
  assert.ok(!wrongWorkbench.text.includes(sc.group.namespace))
  const anonymous = await harness.request(`${base}/bindings`)
  assert.equal(anonymous.status, 401)
  assert.ok(!anonymous.text.includes(sc.group.namespace))
})

test('IC-006 只读成员可查单但不可绑定、运行或取消', async () => {
  const state = await setup(
    harness,
    { profileKey: 'image-default', parameters: {}, aspectRatio: '9:16' },
    'ic006-viewer',
  )
  const { sc, projectId } = state
  const base = imageWorkflowsPath(sc, projectId)
  const run = runOf(await startRun(harness, state, 'ic006-viewer-base'), 202)
  const viewer = await harness.addViewer(sc)
  const viewerRead = await harness.request(`${base}/runs/${run.runId}`, { cookie: viewer.cookie })
  assert.equal(viewerRead.status, 200, viewerRead.text)
  assertNoLeak(viewerRead, sc)
  const viewerBind = await harness.request(`${base}/bindings`, {
    method: 'POST',
    cookie: viewer.cookie,
    body: {
      templateId: state.templateId,
      templateVersion: 1,
      canvasId: state.canvasId,
      nodeId: 'config-node',
      expectedCanvasVersion: 2,
    },
  })
  assertError(viewerBind, 403, 'ROLE_FORBIDDEN', sc)
  const viewerRun = await harness.request(`${base}/runs`, {
    method: 'POST',
    cookie: viewer.cookie,
    body: runBody(state, 'ic006-viewer-run'),
  })
  assertError(viewerRun, 403, 'ROLE_FORBIDDEN', sc)
  const viewerCancel = await harness.request(
    `${base}/runs/${run.runId}/items/${run.items[0]!.itemId}/cancel`,
    { method: 'POST', cookie: viewer.cookie, body: {} },
  )
  assertError(viewerCancel, 403, 'ROLE_FORBIDDEN', sc)
})
