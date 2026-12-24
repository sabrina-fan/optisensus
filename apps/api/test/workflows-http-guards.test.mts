import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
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
