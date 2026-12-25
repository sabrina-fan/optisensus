import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { usageClient } from './support/usage-http-harness.mts'
import { startFrameStudioHarness, type FrameStudioHarness } from './support/frame-studio-http-harness.mts'
import {
  TIME_BASE,
  assetsPath,
  attachmentsOf,
  bindStudioHttp,
  client,
  codeOf,
  configure,
  createJob,
  get,
  harness,
  jobBody,
  mappingOf,
  outputOf,
  readiness,
  sourceOf,
  usage,
  waitTerminal,
} from './support/frame-studio-http-helpers.mts'
import { runReadinessHttpFlow } from './support/frame-studio-http-readiness-flow.mts'
import { runExactHttpFlow } from './support/frame-studio-http-exact-flow.mts'
import { runPreviewHttpFlow } from './support/frame-studio-http-preview-flow.mts'
import { runResumeHttpFlow } from './support/frame-studio-http-resume-flow.mts'
import { runFailureHttpFlow } from './support/frame-studio-http-failure-flow.mts'

let h: FrameStudioHarness

before(async () => {
  h = await startFrameStudioHarness()
  bindStudioHttp(h, usageClient(h as never))
})

after(async () => {
  await h?.close()
})

test('源上传就绪：分段续传、真实探测定位、旋转与失败原因', async () => {
  await runReadinessHttpFlow()
})

test('精确取帧：41.66 与 41.67ms 分别取帧 0/1，验图登记、COS 上传、结算与源视频 Range', async () => {
  await runExactHttpFlow()
})

test('预览链接：Range、过期刷新不重执行、撤销与历史重新鉴权隔离', async () => {
  await runPreviewHttpFlow()
})

test('上传续签与重开：同对象续传、重复完成只登记一次', async () => {
  await runResumeHttpFlow()
})

test('验图与执行异常：拒绝不登记、不发布、不结算并释放预算', async () => {
  await runFailureHttpFlow()
})

test('引用未确认与缺失对象时不生成取帧单，也不预留额度', async () => {
  const sc = await harness().scenario('reference')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const versionId = uploaded.version.versionId
  await configure(sc)
  const refDelete = await client().request(
    `${assetsPath(sc)}/${uploaded.assetId}/references/${uploaded.reference.id}`,
    { method: 'DELETE', cookie: sc.group.account.cookie },
  )
  assert.ok(refDelete.status >= 200 && refDelete.status < 300, refDelete.text)
  const viewed = await readiness(sc, {
    kind: 'version',
    assetId: uploaded.assetId,
    versionId,
    mapping: mappingOf(0),
    requestPoint: { pts: 12498, ...TIME_BASE },
  })
  assert.equal(viewed.status, 200, viewed.text)
  const readinessView = (viewed.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(readinessView.state, 'failed')
  assert.equal(readinessView.reason, 'REFERENCE_UNCONFIRMED')
  const rejected = await createJob(sc, jobBody('reference-missing-job', uploaded, 0, 12498))
  assert.equal(rejected.status, 409, rejected.text)
  assert.equal(codeOf(rejected), 'SOURCE_NOT_READY')
  const jobs = await get(sc, harness().jobPath(sc))
  assert.equal((jobs.body as { jobs: unknown[] }).jobs.length, 0)
  const summary = await usage().summary(sc)
  assert.equal(summary.reservations.length, 0)
  assert.equal(summary.ledgerEntries.length, 0)

  const missingSource = await readiness(sc, {
    kind: 'version',
    assetId: uploaded.assetId,
    versionId: 'av_missing_missing',
    mapping: mappingOf(0),
    requestPoint: { pts: 12498, ...TIME_BASE },
  })
  const missingView = (missingSource.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(missingView.state, 'failed')
  assert.equal(missingView.reason, 'OBJECT_MISSING')
  const missingJob = await createJob(
    sc,
    jobBody('missing-version-job', uploaded, 0, 12498, {
      source: sourceOf(uploaded, { versionId: 'av_missing_missing', objectVersion: 'av_missing_missing' }),
      attachments: attachmentsOf('av_missing_missing', 0),
    }),
  )
  assert.equal(missingJob.status, 409, missingJob.text)
  assert.equal(codeOf(missingJob), 'SOURCE_NOT_READY')
  const jobsAfter = await get(sc, harness().jobPath(sc))
  assert.equal((jobsAfter.body as { jobs: unknown[] }).jobs.length, 0)
})

test('平台写授权输出：writeId 完成登记，错摘要不登记不结算', async () => {
  const sc = await harness().scenario('write-grant-output')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  harness().platform.setOutputViaWriteGrant(true)
  try {
    const created = await createJob(sc, jobBody('write-grant-output-ok', uploaded, 0, 12498))
    assert.equal(created.status, 201, created.text)
    const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
    const job = await waitTerminal(sc, jobId)
    assert.equal(job.status, 'succeeded', JSON.stringify(job))
    const output = outputOf(job)
    const outputVersion = String(output.objectVersion)
    assert.match(outputVersion, /^av_/u)
    const execution = [...harness().platform.executions.values()].find(
      (entry) => entry.idempotencyKey === 'write-grant-output-ok',
    )
    assert.ok(execution)
    const executionVersion = execution.output?.objectVersion
    assert.ok(typeof executionVersion === 'string')
    assert.match(executionVersion, /^wr_/u)
    const registration = output.registration as Record<string, unknown>
    assert.equal(registration.platformVersionId, outputVersion)
    assert.equal((job.reconciliation as Record<string, unknown>).registration, 'recorded')
    assert.equal((job.reconciliation as Record<string, unknown>).settlement, 'settled')

    harness().platform.setOutputMutation('wrong_sha')
    const rejectedCreated = await createJob(sc, jobBody('write-grant-output-wrong-sha', uploaded, 0, 12498))
    assert.equal(rejectedCreated.status, 201, rejectedCreated.text)
    const rejectedId = String((rejectedCreated.body as { job: { jobId: string } }).job.jobId)
    const rejected = await waitTerminal(sc, rejectedId)
    assert.equal(rejected.status, 'failed', JSON.stringify(rejected))
    assert.equal((rejected.error as Record<string, unknown>).code, 'DIGEST_MISMATCH')
    assert.equal(rejected.output, null)
    assert.equal((rejected.reconciliation as Record<string, unknown>).registration, 'not_executed')
    assert.equal((rejected.reconciliation as Record<string, unknown>).settlement, 'released')
    const rejectedExecution = [...harness().platform.executions.values()].find(
      (entry) => entry.idempotencyKey === 'write-grant-output-wrong-sha',
    )
    const rejectedVersion = rejectedExecution?.output?.objectVersion
    assert.ok(typeof rejectedVersion === 'string')
    assert.match(rejectedVersion, /^wr_/u)
    const eventsResponse = await get(sc, `${harness().jobPath(sc)}/${rejectedId}/events`)
    assert.equal(eventsResponse.status, 200, eventsResponse.text)
    const rejectedEvents = (eventsResponse.body as { events: { type: string }[] }).events
    assert.ok(rejectedEvents.some((event) => event.type === 'frame.output_rejected'))
    assert.ok(!rejectedEvents.some((event) => event.type === 'frame.output_registered'))
    assert.ok(!rejectedEvents.some((event) => event.type === 'task.budget_settled'))
  } finally {
    harness().platform.setOutputViaWriteGrant(false)
  }
})
