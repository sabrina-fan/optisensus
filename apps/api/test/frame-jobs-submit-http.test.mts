import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { businessTaskTableDump } from '../../../infrastructure/database/support/task-queue-scan.mts'
import { createApiClient } from './support/identity-http-client.mts'
import {
  createFrameJob,
  frameBody,
  frameEvents,
  frameJobPath,
  frameMapping,
  frameSourceV1,
  frameSourceV2,
  getFrameJob,
  jobOf,
  jobOfBody,
  listFrameJobs,
  reconcileFrameJob,
} from './support/frame-jobs-http.mts'
import {
  assertNoGrantLinks,
  executionFor,
  executionsForKey,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { accountOf, usageClient, type UsageClient } from './support/usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'
const MODEL = 'frame-model-v1'

let h: TaskHarness
let u: UsageClient

before(async () => {
  h = await startTaskHarness()
  u = usageClient(h)
})

after(async () => {
  await h?.close()
})

async function configureBudget(sc: TaskScenario): Promise<void> {
  await u.configure(sc, {
    model: MODEL,
    taskKind: 'clip_frame',
    limits: { fee: 100_000, duration: 100_000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
}

function codeOf(response: { body: unknown }): string {
  return (response.body as { code?: string }).code ?? ''
}

function assertCoreJobView(job: ReturnType<typeof jobOf>): void {
  assert.equal(job.taskKind, 'clip_frame')
  assert.equal(job.status, 'ready')
  assert.equal(job.progress, 0)
  assert.equal(job.executionId, null)
  assert.equal(job.attempts, 0)
  assert.deepEqual(job.intentContext.projectRevision, 1)
  assert.deepEqual(job.intentContext.playerVersion, {
    versionId: 'cfr-a-v1',
    fileName: 'cfr-a-v1.webm',
    kind: 'sample',
    marker: 'CFR-A-SAMPLE-V1',
  })
  assert.deepEqual(job.intentContext.mapping, frameMapping())
  assert.deepEqual(job.intentContext.requestPoint, {
    pts: 9000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 12000,
  })
  assert.equal(job.intentContext.attachmentsBefore, 0)
  assert.equal(job.intentContext.attachmentCount, 1)
  assert.deepEqual(job.outputPolicy, {
    format: 'jpeg',
    sizing: { mode: 'long-edge', maxLongEdge: 1280 },
    quality: 88,
  })
  assert.deepEqual(job.writePolicy, { contentType: 'image/jpeg', maxBytes: 8_388_608 })
  assert.equal(job.source.versionId, 'cfr-a-v1')
  assert.equal(job.source.sha256, 'b'.repeat(64))
  assert.equal(job.source.byteSize, 524_288)
  assert.equal(job.source.objectVersion, 'source-cfr-a-v1')
  assert.equal(job.source.authorizationState, 'active')
  assert.equal(job.outbox.length, 1)
  assert.equal(job.outbox[0]!.operation, 'submit')
  assert.equal(job.outbox[0]!.status, 'pending')
  assert.equal(job.outbox[0]!.attempts, 0)
}

async function assertBudgetReserved(
  h: TaskHarness,
  sc: TaskScenario,
  job: ReturnType<typeof jobOf>,
): Promise<void> {
  assert.equal(job.budget.reservations.length, 2)
  assert.deepEqual(
    job.budget.reservations
      .map((entry) => [entry.unit, entry.status, entry.estimatedAmount])
      .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
    [
      [DURATION, 'reserved', 1000],
      [FEE, 'reserved', 300],
    ],
  )
  assert.equal(job.reconciliation.businessTask, 'recorded')
  assert.equal(job.reconciliation.platformExecution, 'not_started')
  assert.equal(job.reconciliation.platformAttempts, 'unknown')
  assert.equal(job.reconciliation.registration, 'unknown')
  assert.equal(job.reconciliation.settlement, 'reserved')
  assert.deepEqual(job.reconciliation.attachments, { before: 0, attached: 1, total: 1, limit: 3 })
  assert.ok(!('accountId' in job.budget.reservations[0]!))
  const summary = await u.summary(sc, `?taskId=${job.jobId}`)
  assert.equal(accountOf(summary, FEE).reservedAmount, 300)
  assert.equal(accountOf(summary, DURATION).reservedAmount, 1000)
}

async function assertReplayRenewal(
  h: TaskHarness,
  sc: TaskScenario,
  body: Record<string, unknown>,
  job: ReturnType<typeof jobOf>,
): Promise<void> {
  const replayResponse = await createFrameJob(h, sc, body)
  const replay = jobOfBody(replayResponse, 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.job.jobId, job.jobId)
  assert.equal(executionsForKey('frame-v1-750ms').length, 0)
  assert.equal(h.simulator.submissionsFor('frame-v1-750ms').length, 0)
  const renewedExpiry = new Date(Date.now() + 900_000).toISOString()
  const renewedReplay = jobOfBody(
    await createFrameJob(h, sc, {
      ...body,
      source: frameSourceV1({ authorizationExpiresAt: renewedExpiry }),
    }),
    200,
  )
  assert.equal(renewedReplay.replayed, true)
  assert.equal(renewedReplay.job.jobId, job.jobId)
}

async function assertIntentConflicts(
  h: TaskHarness,
  sc: TaskScenario,
  body: Record<string, unknown>,
): Promise<void> {
  const conflictCases: Record<string, unknown>[] = [
    { ...body, source: frameSourceV2() },
    {
      ...body,
      selection: {
        strategy: 'timestamp',
        point: { pts: 9001, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
      },
    },
    {
      ...body,
      output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 77 },
    },
    { ...body, source: frameSourceV1({ fileName: 'cfr-a-other.webm' }) },
  ]
  for (const changed of conflictCases) {
    const conflict = await createFrameJob(h, sc, changed)
    assert.equal(conflict.status, 409, conflict.text)
    assert.equal(codeOf(conflict), 'INTENT_CONFLICT')
  }
}

async function assertNewActionListed(
  h: TaskHarness,
  sc: TaskScenario,
  job: ReturnType<typeof jobOf>,
): Promise<void> {
  assert.equal(executionsForKey('frame-v1-750ms').length, 0)
  const newAction = jobOfBody(await createFrameJob(h, sc, frameBody('frame-same-screen-new')), 201)
  assert.notEqual(newAction.job.jobId, job.jobId)
  assert.equal(newAction.job.intentContext.playerVersion.versionId, 'cfr-a-v1')
  const listed = await listFrameJobs(h, sc)
  assert.equal(listed.status, 200)
  const ids = (listed.body as { jobs: { jobId: string }[] }).jobs.map((entry) => entry.jobId)
  assert.ok(ids.includes(job.jobId))
  assert.ok(ids.includes(newAction.job.jobId))
}

test('CFR-A v1 750ms 创建：版本映射、输出、预留与重放冲突、新操作新单', async () => {
  const sc = await h.scenario('cy')
  await configureBudget(sc)
  const body = frameBody('frame-v1-750ms')
  const createdResponse = await createFrameJob(h, sc, body)
  const { job, replayed } = jobOfBody(createdResponse, 201)
  assert.equal(replayed, false)
  assert.match(job.jobId, /^tsk_/u)
  assert.equal(job.intentKey, 'frame-v1-750ms')
  assertCoreJobView(job)
  await assertBudgetReserved(h, sc, job)
  assertNoGrantLinks(createdResponse.body, '创建响应')
  assert.ok(!createdResponse.text.includes(sc.group.namespace))
  assert.ok(!createdResponse.text.includes('ownerNamespace'))
  await assertReplayRenewal(h, sc, body, job)
  await assertIntentConflicts(h, sc, body)
  await assertNewActionListed(h, sc, job)
})

test('创建阻止非法路径、满 3 张、授权失效与旧修订，且不残留任务与预留', async () => {
  const sc = await h.scenario('ic')
  const beforeList = await listFrameJobs(h, sc)
  const beforeCount = (beforeList.body as { jobs: unknown[] }).jobs.length
  const invalidBodies: Record<string, unknown>[] = [
    frameBody('bad-file-1', { source: frameSourceV1({ fileName: '../secret.webm' }) }),
    frameBody('bad-file-2', { source: frameSourceV1({ fileName: '/tmp/secret.webm' }) }),
    frameBody('bad-file-3', { source: frameSourceV1({ fileName: 'C:\\secret\\a.webm' }) }),
    { ...frameBody('bad-extra'), localPath: '/Users/synthetic/a.webm' },
    frameBody('bad-output', {
      output: { format: 'png', sizing: { mode: 'long-edge', maxLongEdge: 1280 } },
    }),
    frameBody('bad-size', {
      output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1920 }, quality: 88 },
    }),
    frameBody('bad-map', {
      mapping: frameMapping({ frameStartPts: 9120, frameEndPts: 8640 }),
    }),
    frameBody('bad-point', {
      selection: {
        strategy: 'timestamp',
        point: { pts: 9500, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
      },
    }),
  ]
  for (const body of invalidBodies) {
    const response = await createFrameJob(h, sc, body)
    assert.equal(response.status, 400, response.text)
    assert.equal(codeOf(response), 'INVALID_INPUT')
  }
  const full = await createFrameJob(h, sc, frameBody('full-three', { attachmentsBefore: 3 }))
  assert.equal(full.status, 409)
  assert.equal(codeOf(full), 'ATTACHMENT_LIMIT_REACHED')
  const lastSlot = jobOfBody(
    await createFrameJob(h, sc, frameBody('last-slot', { attachmentsBefore: 2 })),
    201,
  )
  assert.equal(lastSlot.job.intentContext.attachmentCount, 3)
  assert.equal(lastSlot.job.reconciliation.attachments.limit, 3)

  const expired = await createFrameJob(
    h,
    sc,
    frameBody('expired-auth', {
      source: frameSourceV1({ authorizationExpiresAt: new Date(Date.now() - 1000).toISOString() }),
    }),
  )
  assert.equal(expired.status, 409)
  assert.equal(codeOf(expired), 'SOURCE_AUTHORIZATION_INVALID')
  const stale = await createFrameJob(h, sc, frameBody('stale-rev', { projectRevision: 2 }))
  assert.equal(stale.status, 409)
  assert.equal(codeOf(stale), 'PROJECT_REVISION_STALE')
  const listAfter = await listFrameJobs(h, sc)
  const jobs = (listAfter.body as { jobs: unknown[] }).jobs
  assert.equal(jobs.length, beforeCount + 1)
  const tasks = await h.listTasks(sc)
  assert.equal((tasks.body as { tasks: unknown[] }).tasks.length, beforeCount + 1)
  const summary = await u.summary(sc)
  assert.equal(summary.reservations.length, 0)
})

async function renameProject(sc: TaskScenario): Promise<void> {
  const projectsPath = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects`
  const renamed = await createApiClient(h.base).request(`${projectsPath}/${sc.project.id}`, {
    method: 'PATCH',
    cookie: sc.group.account.cookie,
    body: { name: '修订二项目' },
  })
  assert.equal(renamed.status, 200, renamed.text)
  assert.equal((renamed.body as { project: { version: number } }).project.version, 2)
}

async function createV2AfterRename(sc: TaskScenario): Promise<ReturnType<typeof jobOf>> {
  const stale = await createFrameJob(h, sc, frameBody('rev-stale-new', { projectRevision: 1 }))
  assert.equal(stale.status, 409)
  assert.equal(codeOf(stale), 'PROJECT_REVISION_STALE')
  const v2 = jobOfBody(
    await createFrameJob(
      h,
      sc,
      frameBody('rev-v2-job', {
        projectRevision: 2,
        source: frameSourceV2(),
        selection: {
          strategy: 'timestamp',
          point: { pts: 9000, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
        },
      }),
    ),
    201,
  ).job
  assert.equal(v2.intentContext.projectRevision, 2)
  assert.equal(v2.source.versionId, 'cfr-a-v2')
  assert.equal(v2.intentContext.playerVersion.marker, 'CFR-A-SAMPLE-V2')
  assert.equal(v2.intentContext.playerVersion.fileName, 'cfr-a-v1.webm')
  assert.equal(v2.source.objectVersion, 'source-cfr-a-v2')
  return v2
}

function assertOldV1Kept(job: ReturnType<typeof jobOf>, v1: ReturnType<typeof jobOf>): void {
  const oldStillV1 = job
  assert.equal(oldStillV1.source.versionId, 'cfr-a-v1')
  assert.equal(oldStillV1.source.sha256, 'b'.repeat(64))
  assert.equal(oldStillV1.source.objectVersion, 'source-cfr-a-v1')
  assert.equal(oldStillV1.intentContext.playerVersion.marker, 'CFR-A-SAMPLE-V1')
  assert.equal(oldStillV1.intentContext.projectRevision, 1)
  assert.equal(v1.intentContext.playerVersion.versionId, 'cfr-a-v1')
}

async function assertProjectIsolation(sc: TaskScenario, v1: ReturnType<typeof jobOf>): Promise<void> {
  const projectsPath = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects`
  const createdProject = await createApiClient(h.base).request(projectsPath, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { name: '隔离项目' },
  })
  assert.equal(createdProject.status, 201, createdProject.text)
  const otherProjectId = (createdProject.body as { project: { id: string } }).project.id
  const otherPath = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${otherProjectId}/frame-jobs/${v1.jobId}`
  const crossProject = await createApiClient(h.base).request(otherPath, {
    cookie: sc.group.account.cookie,
  })
  assert.equal(crossProject.status, 404)
  assert.equal(codeOf(crossProject), 'TASK_NOT_FOUND')
  const anonymous = await createApiClient(h.base).request(`${frameJobPath(sc)}/${v1.jobId}`)
  assert.equal(anonymous.status, 401)
  const foreign = await h.scenario('cy')
  const crossUser = await createApiClient(h.base).request(
    `/v1/workbench/workspaces/${foreign.group.workspaceId}/workbenches/${foreign.group.workbench}/projects/${foreign.project.id}/frame-jobs`,
    { cookie: sc.group.account.cookie },
  )
  assert.equal(crossUser.status, 403)
  assert.ok(!crossUser.text.includes(foreign.group.namespace))
}

test('旧修订不可建新单，旧单保留 v1；同名 v2 新单与旧单互不覆盖；项目隔离与未登录拒绝', async () => {
  const sc = await h.scenario('jm')
  const v1 = jobOfBody(await createFrameJob(h, sc, frameBody('rev-v1-job')), 201).job
  await renameProject(sc)
  await createV2AfterRename(sc)
  assertOldV1Kept(jobOf(await getFrameJob(h, sc, v1.jobId), 200), v1)
  await assertProjectIsolation(sc, v1)
})

test('派发、丢回执重启找回、同名 v2 与队列脱敏', async () => {
  const sc = await h.scenario('cy')
  const body = frameBody('dispatch-v1-750ms')
  const traceId = randomUUID()
  const created = await createFrameJob(h, sc, body, { 'X-Trace-Id': traceId })
  assert.equal(created.headers.get('x-trace-id'), traceId)
  const job = jobOfBody(created, 201).job
  h.simulator.dropNextReceiptAfterPersist()
  const lost = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(lost.status, 'dispatching')
  assert.equal(lost.attempts, 1)
  assert.equal(lost.reconciliation.platformExecution, 'unknown')
  const persisted = executionFor(sc, body.intentKey)
  assert.ok(persisted, '丢回执后模拟器应已持久受理')
  await h.restart()
  const reopened = jobOf(await getFrameJob(h, sc, job.jobId), 200)
  assert.equal(reopened.jobId, job.jobId)
  assert.equal(reopened.status, 'dispatching')
  await new Promise((resolve) => setTimeout(resolve, 130))
  const recovered = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(recovered.status, 'accepted')
  assert.equal(recovered.executionId, persisted.executionId)
  assert.equal(recovered.reconciliation.platformExecution, 'recorded')
  assert.equal(recovered.reconciliation.registration, 'unknown')
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
  assert.equal(
    (h.simulator.submissionsFor(body.intentKey)[0]!.body as { context: { traceId: string } }).context.traceId,
    traceId,
  )
  assert.equal(executionsForKey(body.intentKey).length, 1)
  assert.ok('selection' in persisted.request)
  assert.deepEqual(persisted.request.selection, {
    strategy: 'timestamp',
    point: { pts: 9000, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
  })
  assert.equal(persisted.request.assetVersionId, 'cfr-a-v1')
  const events = await frameEvents(h, sc, job.jobId)
  assert.ok(events.some((event) => event.type === 'task.receipt_lost'))
  assert.ok(events.some((event) => event.type === 'task.lookup_found'))
  assert.ok(events.some((event) => event.type === 'task.submitted' || event.type === 'task.lookup_found'))
  assertNoGrantLinks(recovered, '恢复结果')

  const dumped = await businessTaskTableDump(h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  assert.ok(!dumped.includes('http://'))
  assert.ok(!dumped.includes('https://'))
  assert.ok(!dumped.includes('media-grants'))
  assert.ok(!dumped.includes('/Users/'))
  assert.ok(!dumped.includes('PRIVATE KEY'))
  assert.ok(!dumped.includes('localPath'))
  const task = taskOf(await h.getTask(sc, job.jobId), 200)
  assert.equal(task.id, job.jobId)
})
