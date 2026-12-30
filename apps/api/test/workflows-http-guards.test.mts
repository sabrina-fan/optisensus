import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { connectWorkflowStore } from '../src/workflow-store.ts'
import { workflowTaskIntentKey } from '../src/workflows/task-request.ts'
import { assertViewerIsolation, mutableDefinition } from './support/workflows-http-flow.mts'
import {
  bodyAt,
  runListOf,
  runOf,
  sampleOf,
  startWorkflowHarness,
  workflowListOf,
  workflowOf,
  workflowPath,
  type WorkflowHarness,
  type WorkflowScenario,
} from './support/workflows-http-harness.mts'

let h: WorkflowHarness

before(async () => {
  h = await startWorkflowHarness()
})

after(async () => {
  await h?.close()
})

test('循环与缺输入拒绝执行且不落运行或任务', async () => {
  const sc = await h.newScenario('ic')
  const sample = sampleOf(await h.samples(sc))
  const cyclic = mutableDefinition(sample)
  cyclic.steps[0]!.dependsOn = ['node-merge']
  const cycleWorkflow = workflowOf(await h.createWorkflow(sc, { name: '循环定义', definition: cyclic }), 201)
  const cycleRun = await h.createRun(sc, cycleWorkflow.workflowId, sample.inputs)
  assert.equal(cycleRun.status, 400)
  assert.equal((cycleRun.body as { code: string }).code, 'WORKFLOW_CYCLE')
  assert.match((cycleRun.body as { message: string }).message, /node-source -> node-merge/u)

  const validWorkflow = workflowOf(
    await h.createWorkflow(sc, { name: '缺输入定义', definition: sample.definition }),
    201,
  )
  const missing = await h.createRun(sc, validWorkflow.workflowId, {})
  assert.equal(missing.status, 400)
  assert.equal((missing.body as { code: string }).code, 'WORKFLOW_INPUT_MISSING')
  assert.match((missing.body as { message: string }).message, /source/u)
  const badSource = await h.createRun(sc, validWorkflow.workflowId, {
    source: { ...(sample.inputs.source as Record<string, unknown>), sha256: 'invalid' },
  })
  assert.equal(badSource.status, 400)
  assert.equal((badSource.body as { code: string }).code, 'INVALID_INPUT')
  const extraInput = await h.createRun(sc, validWorkflow.workflowId, {
    ...sample.inputs,
    extra: 'x',
  })
  assert.equal(extraInput.status, 400)
  assert.equal((extraInput.body as { code: string }).code, 'INVALID_INPUT')
  const missingEnvelope = await h.request(workflowPath(sc, `/${validWorkflow.workflowId}/runs`), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: {},
  })
  assert.equal(missingEnvelope.status, 400)
  assert.equal((missingEnvelope.body as { code: string }).code, 'INVALID_INPUT')

  const cySample = sampleOf(await h.samples(await h.newScenario('cy')))
  const mismatched = await h.createWorkflow(sc, {
    name: '跨工作台定义',
    definition: cySample.definition,
  })
  assert.equal(mismatched.status, 400)
  assert.equal((mismatched.body as { code: string }).code, 'WORKFLOW_KIND_MISMATCH')
  const invalidAction = mutableDefinition(sample)
  invalidAction.steps[0]!.action = 'draft-preview'
  const badDefinition = await h.createWorkflow(sc, {
    name: '未知动作',
    definition: invalidAction,
  })
  assert.equal(badDefinition.status, 400)
  assert.equal((badDefinition.body as { code: string }).code, 'WORKFLOW_INVALID_DEFINITION')

  assert.equal(runListOf(await h.listRuns(sc)).length, 0)
  assert.equal((await h.listTasks(sc)).length, 0)
  assert.equal(workflowListOf(await h.listWorkflows(sc)).length, 2)
})

test('版本快照隔离运行定义并拒绝过期版本写入', async () => {
  const sc = await h.newScenario('cy')
  const sample = sampleOf(await h.samples(sc))
  const workflow = workflowOf(
    await h.createWorkflow(sc, { name: '版本冻结', definition: sample.definition }),
    201,
  )
  const firstRun = runOf(await h.createRun(sc, workflow.workflowId, sample.inputs), 201)
  assert.equal(firstRun.workflowVersion, 1)
  assert.equal(firstRun.steps.length, 3)

  const simplified = mutableDefinition(sample)
  simplified.steps = [simplified.steps[0]!]
  const updated = workflowOf(
    await h.updateWorkflow(sc, workflow.workflowId, {
      expectedVersion: 1,
      definition: simplified,
    }),
    200,
  )
  assert.equal(updated.latestVersion, 2)
  assert.notEqual(updated.definitionHash, workflow.definitionHash)
  assert.equal(updated.definition.steps.length, 1)
  const conflict = await h.updateWorkflow(sc, workflow.workflowId, {
    expectedVersion: 1,
    definition: simplified,
  })
  assert.equal(conflict.status, 409)
  assert.equal((conflict.body as { code: string }).code, 'WORKFLOW_VERSION_CONFLICT')

  const frozen = runOf(await h.getRun(sc, firstRun.runId), 200)
  assert.equal(frozen.workflowVersion, 1)
  assert.equal(frozen.steps.length, 3)
  assert.equal(frozen.status, 'waiting')
  const secondRun = runOf(await h.createRun(sc, workflow.workflowId, sample.inputs), 201)
  assert.equal(secondRun.workflowVersion, 2)
  assert.equal(secondRun.steps.length, 1)
  const secondExec = h.execution(sc, workflowTaskIntentKey(secondRun.runId, 'draft-preview', 1))
  assert.ok(secondExec)
  h.simulator.complete(secondExec.executionId)
  assert.equal(runOf(await h.advance(sc, secondRun.runId), 200).status, 'succeeded')
  assert.equal(runOf(await h.getRun(sc, firstRun.runId), 200).status, 'waiting')
})

test('项目、工作台、空间与只读角色隔离，不泄露跨范围数据', async () => {
  const owner = await h.newScenario('ic')
  const workflow = workflowOf(
    await h.createWorkflow(owner, {
      name: '隔离工作流',
      definition: sampleOf(await h.samples(owner)).definition,
    }),
    201,
  )
  const otherProject = await h.createProject(owner, '同工作台另一项目')
  const otherPath = workflowPath({ ...owner, project: otherProject })
  assert.equal(workflowListOf(await h.request(otherPath, { cookie: owner.group.account.cookie })).length, 0)
  const crossProjectGet = await h.request(`${otherPath}/${workflow.workflowId}`, {
    cookie: owner.group.account.cookie,
  })
  assert.equal(crossProjectGet.status, 404)
  assert.equal((crossProjectGet.body as { code: string }).code, 'WORKFLOW_NOT_FOUND')
  const crossProjectRun = await h.request(`${otherPath}/${workflow.workflowId}/runs`, {
    method: 'POST',
    cookie: owner.group.account.cookie,
    body: { inputs: {} },
  })
  assert.equal(crossProjectRun.status, 404)

  const missingBase = `/v1/workbench/workspaces/${owner.group.workspaceId}/workbenches/ic/projects/prj_missing_sh005/workflows`
  const missingProject = await h.request(missingBase, { cookie: owner.group.account.cookie })
  assert.equal(missingProject.status, 403)
  assert.equal((missingProject.body as { code: string }).code, 'PROJECT_FORBIDDEN')

  const jmProject = await h.createWorkbenchProject(owner, 'jm', '跨工作台项目')
  const crossWorkbench = await h.request(workflowPath({ ...owner, project: jmProject }), {
    cookie: owner.group.account.cookie,
  })
  assert.equal(crossWorkbench.status, 403)
  assert.equal((crossWorkbench.body as { code: string }).code, 'PROJECT_FORBIDDEN')

  const intruder = await h.newScenario('ic')
  const foreignGet = await h.request(workflowPath(owner, `/${workflow.workflowId}`), {
    cookie: intruder.group.account.cookie,
  })
  assert.equal(foreignGet.status, 403)
  assert.deepEqual(Object.keys(foreignGet.body as object).sort(), ['code', 'message'])
  assert.ok(!foreignGet.text.includes('隔离工作流'))

  await assertViewerIsolation(h, owner, workflow.workflowId)

  assert.equal(runListOf(await h.listRuns(owner)).length, 0)
  assert.equal((await h.listTasks(owner)).length, 0)
  const ownGet = await h.getWorkflow(owner, workflow.workflowId)
  assert.equal(ownGet.status, 200)
  assert.equal(bodyAt<{ workflow: { name: string } }>(ownGet, 200).workflow.name, '隔离工作流')
})

async function assertRejectedWithoutEffects(
  sc: WorkflowScenario,
  run: () => ReturnType<WorkflowHarness['createRun']>,
) {
  const before = h.simulator.requests.length
  for (let i = 0; i < 2; i++) {
    assert.equal(bodyAt<{ code: string }>(await run(), 400).code, 'WORKFLOW_CYCLE')
  }
  assert.equal(h.simulator.requests.length, before)
  assert.deepEqual(runListOf(await h.listRuns(sc)), [])
  assert.deepEqual(await h.listTasks(sc), [])
  const usage = '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/usage/summary'
  const summary = await h.request(usage + '?projectId=' + sc.project.id, { cookie: sc.group.account.cookie })
  assert.partialDeepStrictEqual(bodyAt<object>(summary, 200), {
    counts: { reservations: 0, ledgerEntries: 0 },
    reservations: [],
    ledgerEntries: [],
  })
}

async function assertVersionHistory(sc: WorkflowScenario, workflowId: string, expected: unknown[]) {
  const store = await connectWorkflowStore(h.space.runtimeEnv.OPTISENSUS_WORKFLOWS_DATABASE_URL!)
  const scope = {
    workspaceId: sc.group.workspaceId,
    ownerNamespace: sc.group.namespace,
    workbench: sc.group.workbench,
    projectId: sc.project.id,
  }
  try {
    for (const [index, definition] of expected.entries()) {
      const version = await store.findVersion(scope, workflowId, index + 1)
      assert.deepEqual(version?.definitionJson, definition)
    }
  } finally {
    await store.disconnect()
  }
}

test('循环定义仅供管理编辑，员工分页只列当前可运行版本', async () => {
  const sc = await h.newScenario('ic')
  const member = await h.addMember(sc)
  const viewer = await h.addViewer(sc)
  const sample = sampleOf(await h.samples(sc))
  const cyclic = mutableDefinition(sample)
  cyclic.steps[0]!.dependsOn = ['node-merge']
  const name = '样例-cycle'
  const create = async (definition: unknown) =>
    workflowOf(await h.createWorkflow(sc, { name, definition }), 201)
  const older = await create(sample.definition)
  const draft = await create(cyclic)
  const newer = await create(sample.definition)
  const list = async (query = '', cookie = member.cookie) =>
    workflowListOf(await h.api(sc, query, { cookie })).map((row) => [row.workflowId, row.latestVersion])
  assert.deepEqual(await list(), [
    [newer.workflowId, 1],
    [older.workflowId, 1],
  ])
  assert.deepEqual(await list('', viewer.cookie), await list())
  assert.deepEqual(await list('?offset=0&limit=1'), [[newer.workflowId, 1]])
  assert.deepEqual(await list('?offset=1&limit=1'), [[older.workflowId, 1]])
  assert.deepEqual(await list('?offset=2&limit=1'), [])
  const stale = await h.api(sc, '/' + draft.workflowId, { cookie: member.cookie })
  assert.equal(bodyAt<{ code: string }>(stale, 400).code, 'WORKFLOW_CYCLE')
  assert.equal((await h.api(sc, '?offset=-1')).status, 400)
  assert.equal((await h.api(sc, '?limit=0')).status, 400)
  assert.partialDeepStrictEqual(draft, { runnable: false })
  assert.partialDeepStrictEqual(workflowListOf(await h.listWorkflows(sc)), [
    { workflowId: newer.workflowId, runnable: true },
    { workflowId: draft.workflowId, runnable: false },
    { workflowId: older.workflowId, runnable: true },
  ])
  assert.deepEqual(workflowOf(await h.getWorkflow(sc, draft.workflowId)).definition, cyclic)
  const run = () =>
    h.api(sc, '/' + draft.workflowId + '/runs', {
      cookie: member.cookie,
      method: 'POST',
      body: { inputs: sample.inputs },
    })
  await assertRejectedWithoutEffects(sc, run)
  const before = h.simulator.requests.length
  const revise = async (expectedVersion: number, definition: unknown) =>
    workflowOf(await h.updateWorkflow(sc, draft.workflowId, { expectedVersion, definition }))
  assert.partialDeepStrictEqual(await revise(1, sample.definition), { latestVersion: 2, runnable: true })
  assert.deepEqual(await list('?limit=1'), [[draft.workflowId, 2]])
  const started = runOf(await run(), 201)
  assert.equal(started.workflowVersion, 2)
  assert.ok(h.simulator.requests.length > before)
  assert.partialDeepStrictEqual(await revise(2, cyclic), { latestVersion: 3, runnable: false })
  assert.deepEqual(await list('?limit=2'), [
    [newer.workflowId, 1],
    [older.workflowId, 1],
  ])
  assert.equal(bodyAt<{ code: string }>(await run(), 400).code, 'WORKFLOW_CYCLE')
  assert.equal(runOf(await h.getRun(sc, started.runId)).workflowVersion, 2)
  assert.equal(runListOf(await h.listRuns(sc)).length, 1)
  await assertVersionHistory(sc, draft.workflowId, [cyclic, sample.definition, cyclic])
})
