import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editingAdapter } from '../src/workflows/adapters/cy/editing.ts'
import { canvasAdapter } from '../src/workflows/adapters/ic/canvas.ts'
import { segmentsAdapter } from '../src/workflows/adapters/jm/segments.ts'
import { WORKFLOW_ADAPTERS, adapterForRun, adapterForWorkbench } from '../src/workflows/adapters/registry.ts'
import { buildWorkflowTaskRequest, workflowTaskIntentKey } from '../src/workflows/task-request.ts'
import {
  parseMediaSource,
  parseRunInputs,
  parseWorkflowDefinition,
} from '../src/workflows/workflow-definition.ts'
import { dependentIds, requireAcyclic, topologicalOrder } from '../src/workflows/workflow-graph.ts'
import { resumeResetIds, runStatusOf } from '../src/workflows/workflow-state.ts'
import {
  WorkflowError,
  type WorkflowDefinition,
  type WorkflowErrorCode,
  type WorkflowStepRecord,
  type WorkflowStepStatus,
} from '../src/workflows/types.ts'

const ADAPTERS = [canvasAdapter, editingAdapter, segmentsAdapter] as const

function validSource() {
  return {
    assetId: 'asset-synthetic-1',
    versionId: 'av-synthetic-1',
    sha256: 'a'.repeat(64),
    byteSize: 1024,
    objectVersion: 'source-v1',
    authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
    width: 1920,
    height: 1080,
  }
}

function expectWorkflowError(fn: () => unknown, code: WorkflowErrorCode): WorkflowError {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof WorkflowError, `应抛出 WorkflowError: ${String(error)}`)
    assert.equal(error.code, code)
    return error
  }
  return assert.fail(`应抛出 ${code}`)
}

function mutableDefinition(adapter: (typeof ADAPTERS)[number]): {
  kind: string
  inputs: { name: string; type: string }[]
  steps: Record<string, unknown>[]
} {
  return JSON.parse(JSON.stringify(adapter.sample.definition)) as {
    kind: string
    inputs: { name: string; type: string }[]
    steps: Record<string, unknown>[]
  }
}

function stepRecord(
  stepId: string,
  status: WorkflowStepStatus,
  input: { dependsOn?: string[]; stepType?: string } = {},
): WorkflowStepRecord {
  const now = new Date('2026-01-01T00:00:00.000Z')
  return {
    id: `row-${stepId}`,
    runId: 'run-1',
    stepId,
    title: stepId,
    stepType: input.stepType ?? 'execute',
    dependsOnJson: input.dependsOn ?? [],
    requiresJson: ['source'],
    status,
    attempt: 0,
    taskId: null,
    taskStatus: null,
    outputJson: null,
    errorJson: null,
    decisionJson: null,
    attemptsJson: [],
    startedAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

test('三个工作台样例定义可解析，编排互不混用', () => {
  assert.equal(WORKFLOW_ADAPTERS.length, 3)
  for (const adapter of ADAPTERS) {
    assert.equal(adapterForWorkbench(adapter.workbench), adapter)
    const definition = parseWorkflowDefinition(adapter.sample.definition, adapter)
    assert.equal(definition.kind, adapter.kind)
    assert.equal(adapterForRun({ kind: definition.kind, workbench: adapter.workbench }), adapter)
    assert.throws(() => adapterForRun({ kind: definition.kind, workbench: 'unknown' }))
    const order = requireAcyclic(definition)
    assert.equal(order.length, definition.steps.length)
    for (const step of definition.steps) {
      assert.ok(step.dependsOn.every((dep) => order.indexOf(dep) < order.indexOf(step.id)))
      if (step.type === 'execute') assert.ok(adapter.executeActions[step.action])
      else assert.ok(adapter.confirmActions.includes(step.action))
    }
  }
  assert.equal(canvasAdapter.kind, 'canvas-nodes')
  assert.equal(editingAdapter.kind, 'editing-approval')
  assert.equal(segmentsAdapter.kind, 'segment-review')
  assert.deepEqual(
    canvasAdapter.sample.definition.steps.map((step) => step.id),
    ['node-source', 'node-style', 'node-merge'],
  )
  assert.deepEqual(
    editingAdapter.sample.definition.steps.map((step) => step.id),
    ['draft-preview', 'approval-gate', 'sample-render'],
  )
  assert.deepEqual(
    segmentsAdapter.sample.definition.steps.map((step) => step.id),
    ['segment-1', 'segment-2', 'segment-3', 'review-gate', 'compose'],
  )
})

test('运行前检查循环依赖并列出环路路径', () => {
  const selfCycle = mutableDefinition(canvasAdapter)
  selfCycle.steps[0]!.dependsOn = ['node-source']
  const parsedSelf = parseWorkflowDefinition(selfCycle, canvasAdapter)
  const selfError = expectWorkflowError(() => requireAcyclic(parsedSelf), 'WORKFLOW_CYCLE')
  assert.match(selfError.message, /node-source -> node-source/u)

  const twoCycle = mutableDefinition(canvasAdapter)
  twoCycle.steps[0]!.dependsOn = ['node-merge']
  const parsedTwo = parseWorkflowDefinition(twoCycle, canvasAdapter)
  const twoError = expectWorkflowError(() => requireAcyclic(parsedTwo), 'WORKFLOW_CYCLE')
  assert.match(twoError.message, /node-source -> node-merge -> node-source/u)

  const result = topologicalOrder(parsedTwo.steps)
  assert.ok(result.cycle !== null)
  assert.deepEqual(result.cycle, ['node-source', 'node-merge', 'node-source'])
  assert.deepEqual(
    dependentIds(
      [
        { stepId: 'a', dependsOn: [] },
        { stepId: 'b', dependsOn: ['a'] },
        { stepId: 'c', dependsOn: ['b'] },
        { stepId: 'd', dependsOn: [] },
      ],
      ['a'],
    ),
    new Set(['b', 'c']),
  )
})

test('定义拒绝类型不匹配、未知动作、缺输入声明与结构错误', () => {
  expectWorkflowError(
    () => parseWorkflowDefinition(editingAdapter.sample.definition, canvasAdapter),
    'WORKFLOW_KIND_MISMATCH',
  )
  const wrongAction = mutableDefinition(canvasAdapter)
  wrongAction.steps[0]!.action = 'draft-preview'
  expectWorkflowError(
    () => parseWorkflowDefinition(wrongAction, canvasAdapter),
    'WORKFLOW_INVALID_DEFINITION',
  )
  const unknownDep = mutableDefinition(canvasAdapter)
  unknownDep.steps[0]!.dependsOn = ['missing-step']
  expectWorkflowError(() => parseWorkflowDefinition(unknownDep, canvasAdapter), 'WORKFLOW_INVALID_DEFINITION')
  const badConfirm = mutableDefinition(editingAdapter)
  badConfirm.steps[1]!.action = 'draft-preview'
  expectWorkflowError(
    () => parseWorkflowDefinition(badConfirm, editingAdapter),
    'WORKFLOW_INVALID_DEFINITION',
  )
  const noSource = mutableDefinition(canvasAdapter)
  noSource.inputs = [{ name: 'other', type: 'media-source' }]
  expectWorkflowError(() => parseWorkflowDefinition(noSource, canvasAdapter), 'WORKFLOW_INVALID_DEFINITION')
  const extraKey = { ...mutableDefinition(canvasAdapter), extra: true }
  expectWorkflowError(() => parseWorkflowDefinition(extraKey, canvasAdapter), 'WORKFLOW_INVALID_DEFINITION')
})

test('运行输入缺失、未知、类型错误分别拒绝', () => {
  const canvas = parseWorkflowDefinition(canvasAdapter.sample.definition, canvasAdapter)
  const missing = expectWorkflowError(() => parseRunInputs(canvas, {}), 'WORKFLOW_INPUT_MISSING')
  assert.match(missing.message, /source/u)
  expectWorkflowError(() => parseRunInputs(canvas, null), 'INVALID_INPUT')
  expectWorkflowError(() => parseRunInputs(canvas, { source: validSource(), extra: 'x' }), 'INVALID_INPUT')
  expectWorkflowError(
    () => parseRunInputs(canvas, { source: { ...validSource(), sha256: 'bad' } }),
    'INVALID_INPUT',
  )
  const normalized = parseRunInputs(canvas, { source: validSource() })
  assert.deepEqual(normalized.source, validSource())
  assert.equal(parseMediaSource({ ...validSource(), sha256: 'ff' }), undefined)

  const withText = mutableDefinition(canvasAdapter)
  withText.inputs.push({ name: 'note', type: 'text' })
  const textDef: WorkflowDefinition = parseWorkflowDefinition(withText, canvasAdapter)
  const textMissing = expectWorkflowError(
    () => parseRunInputs(textDef, { source: validSource() }),
    'WORKFLOW_INPUT_MISSING',
  )
  assert.match(textMissing.message, /note/u)
  assert.deepEqual(parseRunInputs(textDef, { source: validSource(), note: '  合成说明  ' }), {
    source: validSource(),
    note: '合成说明',
  })
  expectWorkflowError(() => parseRunInputs(textDef, { source: validSource(), note: '   ' }), 'INVALID_INPUT')
})

test('运行状态优先级与恢复只重置失败步骤及未完成下游', () => {
  assert.equal(runStatusOf([]), 'pending')
  assert.equal(runStatusOf([{ status: 'succeeded' }, { status: 'succeeded' }]), 'succeeded')
  assert.equal(runStatusOf([{ status: 'running' }, { status: 'pending' }]), 'waiting')
  assert.equal(runStatusOf([{ status: 'pending' }, { status: 'succeeded' }]), 'running')
  assert.equal(
    runStatusOf([{ status: 'waiting_confirmation' }, { status: 'running' }]),
    'waiting_confirmation',
  )
  assert.equal(runStatusOf([{ status: 'failed' }, { status: 'waiting_confirmation' }]), 'failed')

  const steps = [
    stepRecord('a', 'succeeded'),
    stepRecord('b', 'failed', { dependsOn: ['a'] }),
    stepRecord('c', 'pending', { dependsOn: ['b'] }),
    stepRecord('gate', 'failed', { dependsOn: ['a'], stepType: 'confirm' }),
    stepRecord('after-gate', 'pending', { dependsOn: ['gate'] }),
    stepRecord('parallel', 'succeeded'),
    stepRecord('parallel-next', 'pending', { dependsOn: ['parallel'] }),
  ]
  assert.deepEqual(resumeResetIds(steps), ['b', 'c', 'gate', 'after-gate'])
  assert.deepEqual(resumeResetIds(steps.filter((step) => step.status === 'succeeded')), [])
})

test('工作流任务请求复用任务契约且幂等键按尝试区分', () => {
  const key1 = workflowTaskIntentKey('wfr_1', 'node-source', 1)
  const key2 = workflowTaskIntentKey('wfr_1', 'node-source', 2)
  const key3 = workflowTaskIntentKey('wfr_1', 'node-style', 1)
  assert.equal(key1, 'wf-wfr_1-node-source-1')
  assert.notEqual(key1, key2)
  assert.notEqual(key1, key3)
  const recipe = canvasAdapter.executeActions['node-source']!
  const source = parseMediaSource(validSource())
  assert.ok(source)
  const body = buildWorkflowTaskRequest({ recipe, source, intentKey: key1 })
  assert.equal(body.contractVersion, '0.2.0')
  assert.equal(body.operation, 'media.frame')
  assert.equal(body.taskKind, 'node_frame')
  assert.equal(body.intentKey, key1)
  assert.equal(body.requiresApproval, false)
  assert.deepEqual(body.retryPolicy, {
    maxAttempts: 1,
    baseDelayMs: 0,
    maxDelayMs: 0,
    retryOn: [],
  })
  assert.deepEqual(body.selection, { strategy: 'head' })
  assert.equal((body.write as { contentType: string }).contentType, 'image/png')
})
