import assert from 'node:assert/strict'
import type { FrameRequestV2 } from '../../src/mp-003-contract.ts'
import { requestSemanticDigest } from '../../src/mp-003-contract.ts'
import {
  readTaskWorkerState,
  type TaskWorkerProbe,
} from '../../../../infrastructure/database/support/worker-probe.mts'
import {
  jpegBody,
  taskOf,
  type TaskBody,
  type TaskHarness,
  type TaskScenario,
  type TaskView,
} from './tasks-http-harness.mts'
import { usageClient, type UsageClient } from './usage-http-harness.mts'
import { waitFor, type WorkerProcess } from './worker-process.mts'

function sleep(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

async function waitTask(
  h: TaskHarness,
  sc: TaskScenario,
  taskId: string,
  predicate: (task: TaskView) => boolean,
  label: string,
): Promise<TaskView> {
  return waitFor(
    async () => {
      const task = taskOf(await h.getTask(sc, taskId), 200)
      return predicate(task) ? task : undefined
    },
    { label, timeoutMs: 15_000 },
  )
}

type PreparedRebind = {
  readonly body: TaskBody
  readonly taskId: string
  readonly executionId: string
  readonly originalDigest: string
  readonly beforeState: TaskWorkerProbe
}

async function prepareAcceptedTask(h: TaskHarness, sc: TaskScenario): Promise<PreparedRebind> {
  const body = jpegBody('worker-rebind-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  const accepted = await waitTask(h, sc, created.id, (task) => task.status === 'accepted', '首次受理')
  const executionId = accepted.executionId!
  assert.equal(accepted.attempts, 1)
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
  const beforeState = await readTaskWorkerState(h.adminUrl, created.id)
  assert.equal(beforeState.localAttempts, 1)
  assert.equal(beforeState.submitAttempts, 1)
  assert.equal(beforeState.submitStatus, 'done')
  assert.ok(beforeState.executionReboundAt)
  const originalExecution = h.simulator.executionOf(executionId)
  assert.ok(originalExecution)
  return {
    body,
    taskId: created.id,
    executionId,
    originalDigest: originalExecution.requestDigest,
    beforeState,
  }
}

function assertRebindRequests(h: TaskHarness, prepared: PreparedRebind): void {
  const submissions = h.simulator.submissionsFor(prepared.body.intentKey)
  assert.equal(submissions.length, 2)
  const firstBody = submissions[0]!.body as FrameRequestV2
  const secondBody = submissions[1]!.body as FrameRequestV2
  assert.equal(firstBody.idempotencyKey, prepared.body.intentKey)
  assert.equal(secondBody.idempotencyKey, prepared.body.intentKey)
  assert.equal(requestSemanticDigest(firstBody), requestSemanticDigest(secondBody))
  assert.equal(requestSemanticDigest(secondBody), prepared.originalDigest)
  assert.notEqual(firstBody.transfer.readGrants[0]!.url, secondBody.transfer.readGrants[0]!.url)
  assert.notEqual(firstBody.transfer.writeGrant.url, secondBody.transfer.writeGrant.url)
  assert.equal(secondBody.transfer.readGrants[0]!.url.startsWith('http'), true)
  assert.equal(secondBody.transfer.writeGrant.url.startsWith('http'), true)
}

async function assertRebindEvents(
  h: TaskHarness,
  sc: TaskScenario,
  taskId: string,
  executionId: string,
): Promise<void> {
  await waitFor(
    async () => {
      const events = await h.events(sc, taskId)
      return events.some((event) => event.type === 'task.execution_rebound') ? true : undefined
    },
    { label: '重绑事件', timeoutMs: 10_000 },
  )
  const events = await h.events(sc, taskId)
  assert.equal(events.filter((event) => event.type === 'task.dispatch_started').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.submitted').length, 1)
  const rebound = events.find((event) => event.type === 'task.execution_rebound')
  assert.ok(rebound)
  assert.equal(rebound.payload.executionId, executionId)
  assert.equal(rebound.payload.idempotencyKey, 'worker-rebind-1')
  assert.equal(rebound.payload.attempt, 1)
}

async function assertRebindState(h: TaskHarness, prepared: PreparedRebind): Promise<void> {
  const state = await readTaskWorkerState(h.adminUrl, prepared.taskId)
  assert.equal(state.localAttempts, 1)
  assert.equal(state.executionId, prepared.executionId)
  assert.equal(state.submitStatus, 'done')
  assert.equal(state.submitAttempts, 1)
  assert.ok(state.executionReboundAt)
  assert.ok(Date.parse(state.executionReboundAt) >= Date.parse(prepared.beforeState.executionReboundAt!))
  const executions = [...h.simulator.executions.values()].filter(
    (entry) => entry.idempotencyKey === prepared.body.intentKey,
  )
  assert.equal(executions.length, 1)
  assert.equal(executions[0]!.executionId, prepared.executionId)
  assert.equal(executions[0]!.requestDigest, prepared.originalDigest)
  assert.ok(
    executions[0]!.events.some(
      (event) => event.type === 'grants_rebound' && event.payload.idempotencyKey === prepared.body.intentKey,
    ),
  )
}

type RebindWorkers = {
  readonly h: TaskHarness
  readonly sc: TaskScenario
  readonly prepared: PreparedRebind
  readonly u: UsageClient
}

async function startSecondWorker(h: TaskHarness): Promise<WorkerProcess> {
  return h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-rebind-second',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '50',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '300',
    },
  })
}

async function waitRebindSubmission(h: TaskHarness, intentKey: string): Promise<void> {
  await waitFor(() => (h.simulator.submissionsFor(intentKey).length === 2 ? true : undefined), {
    label: '同键重绑提交',
    timeoutMs: 15_000,
  })
}

async function startThirdWorker(h: TaskHarness): Promise<WorkerProcess> {
  return h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-rebind-third',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '50',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '60000',
    },
  })
}

async function assertSettledOnce(input: RebindWorkers): Promise<void> {
  const { h, sc, prepared, u } = input
  await waitFor(
    async () => {
      const events = await h.events(sc, prepared.taskId)
      return events.filter((event) => event.type === 'task.budget_settled').length === 1 ? true : undefined
    },
    { label: '重绑任务预算结算', timeoutMs: 10_000 },
  )
  await sleep(300)
  const events = await h.events(sc, prepared.taskId)
  assert.equal(events.filter((event) => event.type === 'task.execution_rebound').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.submitted').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.terminal').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.budget_reserved').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.budget_settled').length, 1)
  const summary = await u.summary(sc, `?taskId=${prepared.taskId}`)
  assert.equal(summary.reservations.length, 2)
  assert.ok(summary.reservations.every((entry) => entry.status === 'settled'))
  assert.deepEqual(summary.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
}

async function completeReboundTask(input: RebindWorkers): Promise<void> {
  const { h, sc, prepared } = input
  h.simulator.progress(prepared.executionId, 45)
  const running = await waitTask(h, sc, prepared.taskId, (task) => task.progress === 45, '重绑后进度恢复')
  assert.ok(running.status === 'accepted' || running.status === 'running')
  h.simulator.complete(prepared.executionId)
  const done = await waitTask(h, sc, prepared.taskId, (task) => task.status === 'succeeded', '重绑后终态')
  assert.equal(done.executionId, prepared.executionId)
  assert.equal(done.progress, 100)
  assert.ok(done.output)
  assert.equal(h.simulator.submissionsFor(prepared.body.intentKey).length, 2)
}

export async function runWorkerRebindFlow(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('ic')
  const u = usageClient(h)
  await u.configure(sc, {
    model: 'worker-rebind-model',
    taskKind: 'node_frame',
    limits: { fee: 1000, duration: 2000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const firstWorker = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-rebind-first',
      OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '60000',
    },
  })
  let secondWorker: WorkerProcess | undefined
  let thirdWorker: WorkerProcess | undefined
  try {
    const prepared = await prepareAcceptedTask(h, sc)
    await h.stopWorker(firstWorker)
    await h.restart()
    h.simulator.loseGrants(prepared.executionId)
    assert.equal(h.simulator.complete(prepared.executionId).status, 'queued')
    secondWorker = await startSecondWorker(h)
    await waitRebindSubmission(h, prepared.body.intentKey)
    await h.stopWorker(secondWorker)
    secondWorker = undefined
    assertRebindRequests(h, prepared)
    await assertRebindEvents(h, sc, prepared.taskId, prepared.executionId)
    await assertRebindState(h, prepared)
    thirdWorker = await startThirdWorker(h)
    await completeReboundTask({ h, sc, prepared, u })
    await assertSettledOnce({ h, sc, prepared, u })
  } finally {
    await h.stopWorker(firstWorker)
    if (secondWorker !== undefined) await h.stopWorker(secondWorker)
    if (thirdWorker !== undefined) await h.stopWorker(thirdWorker)
  }
}
