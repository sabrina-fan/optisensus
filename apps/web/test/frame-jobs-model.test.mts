import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFrameDraft, frameDraftReducer } from '../lib/frame-jobs-draft.ts'
import {
  applyFrameEvent,
  mergeEvents,
  parseSseFrames,
  reduceFrameEvents,
  streamAfterQuery,
  streamHeaders,
} from '../lib/frame-jobs-events.ts'
import {
  attachBlockMessage,
  attachBlockReason,
  buildFrameJobBody,
  FRAME_MAPPING,
  FRAME_REQUEST_POINT,
  FRAME_SOURCE_PRESETS,
  frameJobUrl,
  frameJobsBasePath,
  mappingEndMs,
  mappingStartMs,
} from '../lib/frame-jobs-model.ts'
import {
  parseEventsEnvelope,
  parseFrameJob,
  parseFrameJobEvent,
  parseJobEnvelope,
} from '../lib/frame-jobs-parser.ts'
import {
  isTerminalStatus,
  statusDescription,
  statusLabel,
  streamShouldStop,
  timeMs,
} from '../lib/frame-jobs-types.ts'
import { eventOf, jobFixture, jobOf } from './support/frame-jobs-model-fixtures.mts'

test('CFR-A v1/v2 请求编译、请求点 750ms 与实际帧起点 720ms 映射', () => {
  assert.equal(timeMs(FRAME_REQUEST_POINT), 750)
  assert.equal(mappingStartMs(FRAME_MAPPING), 720)
  assert.equal(mappingEndMs(FRAME_MAPPING), 760)
  const v1 = buildFrameJobBody({
    intentKey: 'cy-frame-v1-1',
    projectRevision: 3,
    versionKey: 'v1',
    authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
    attachmentsBefore: 2,
  })
  assert.equal(v1.intentKey, 'cy-frame-v1-1')
  assert.equal(v1.projectRevision, 3)
  assert.equal(v1.attachmentsBefore, 2)
  assert.deepEqual(v1.mapping, {
    version: 'cfr-a-mapping-v1',
    timeBaseNumerator: 1,
    timeBaseDenominator: 12000,
    frameIndex: 18,
    frameStartPts: 8640,
    frameEndPts: 9120,
  })
  assert.deepEqual(v1.selection, {
    strategy: 'timestamp',
    point: { pts: 9000, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
  })
  assert.deepEqual(v1.output, {
    format: 'jpeg',
    sizing: { mode: 'long-edge', maxLongEdge: 1280 },
    quality: 88,
  })
  const source = v1.source as Record<string, unknown>
  assert.equal(source.versionId, 'cfr-a-v1')
  assert.equal(source.fileName, 'cfr-a-sample.webm')
  assert.equal(source.marker, 'CFR-A-SAMPLE-V1')
  assert.equal(source.sha256, 'b'.repeat(64))
  assert.equal(source.objectVersion, 'source-cfr-a-v1')
  const next = buildFrameJobBody({
    intentKey: 'cy-frame-v2-2',
    projectRevision: 3,
    versionKey: 'v2',
    authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
    attachmentsBefore: 0,
  })
  const nextSource = next.source as Record<string, unknown>
  assert.equal(nextSource.fileName, 'cfr-a-sample.webm')
  assert.equal(nextSource.versionId, 'cfr-a-v2')
  assert.equal(nextSource.marker, 'CFR-A-SAMPLE-V2')
  assert.equal(nextSource.sha256, 'c'.repeat(64))
  assert.equal(nextSource.objectVersion, 'source-cfr-a-v2')
  assert.notEqual(nextSource.versionId, source.versionId)
  assert.equal(FRAME_SOURCE_PRESETS.v1.source.fileName, FRAME_SOURCE_PRESETS.v2.source.fileName)
  assert.equal(
    frameJobsBasePath('ws 1', 'prj-1'),
    '/api/cy/frame-jobs/ws%201/workbenches/cy/projects/prj-1/frame-jobs',
  )
  assert.equal(frameJobUrl('/x', 'job/1', 'reconcile'), '/x/job%2F1/reconcile')
})

test('附件上限、授权失效与只读阻止新操作；变更产生新意图，同操作保持意图', () => {
  assert.equal(attachBlockReason({ attachmentsCount: 2, authorizationValid: true, canWrite: true }), 'none')
  assert.equal(
    attachBlockReason({ attachmentsCount: 3, authorizationValid: true, canWrite: true }),
    'attachment_limit',
  )
  assert.match(attachBlockMessage('attachment_limit'), /3 张/u)
  assert.equal(
    attachBlockReason({ attachmentsCount: 2, authorizationValid: false, canWrite: true }),
    'authorization_invalid',
  )
  assert.match(attachBlockMessage('authorization_invalid'), /授权已失效/u)
  assert.equal(
    attachBlockReason({ attachmentsCount: 0, authorizationValid: true, canWrite: false }),
    'read_only',
  )
  const initial = createFrameDraft('v1')
  assert.equal(initial.attachments.length, 2)
  const added = frameDraftReducer(initial, { type: 'add_existing_attachment' })
  assert.equal(added.attachments.length, 3)
  assert.notEqual(added.operationId, initial.operationId)
  assert.equal(frameDraftReducer(added, { type: 'add_existing_attachment' }), added)
  const removed = frameDraftReducer(added, { type: 'remove_attachment', attachmentId: 'existing-2' })
  assert.equal(removed.attachments.length, 2)
  assert.notEqual(removed.operationId, added.operationId)
  const attached = frameDraftReducer(removed, {
    type: 'attach_current',
    attachment: { id: 'current-1', label: '当前帧 750 ms（合成）', kind: 'current' },
  })
  assert.equal(attached.attachments.length, 3)
  assert.equal(attached.attachments.at(-1)?.kind, 'current')
  assert.notEqual(attached.operationId, removed.operationId)
  assert.equal(
    frameDraftReducer(attached, {
      type: 'attach_current',
      attachment: { id: 'current-1', label: '重复', kind: 'current' },
    }),
    attached,
  )
  const switched = frameDraftReducer(attached, { type: 'set_version', versionKey: 'v2' })
  assert.equal(switched.versionKey, 'v2')
  assert.notEqual(switched.operationId, attached.operationId)
  assert.equal(frameDraftReducer(switched, { type: 'set_version', versionKey: 'v2' }), switched)
  const invalid = frameDraftReducer(switched, { type: 'set_authorization_valid', valid: false })
  assert.equal(invalid.authorizationValid, false)
  assert.notEqual(invalid.operationId, switched.operationId)
  const restored = frameDraftReducer(invalid, { type: 'set_authorization_valid', valid: true })
  assert.equal(restored.authorizationValid, true)
  assert.ok(Date.parse(restored.authorizationExpiresAt) > Date.now())
  assert.notEqual(restored.operationId, invalid.operationId)
})

test('响应与事件解析拒绝缺字段载荷', () => {
  const parsed = parseFrameJob(jobFixture())
  assert.ok(parsed)
  assert.equal(parsed.jobId, 'tsk_0123456789abcdef')
  assert.equal(parsed.reconciliation.platformAttempts, 'unknown')
  assert.equal(parsed.intentContext.attachmentsBefore, 2)
  assert.equal(parseFrameJob(jobFixture({ progress: 'bad' })), undefined)
  const envelope = parseJobEnvelope({ status: 'ok', replayed: true, job: jobFixture() })
  assert.equal(envelope?.replayed, true)
  assert.equal(parseJobEnvelope({ status: 'ok' }), undefined)
  const events = parseEventsEnvelope({
    status: 'ok',
    job: {
      jobId: 'tsk_1',
      status: 'accepted',
      progress: 10,
      executionId: 'exe_1',
      executionStatus: 'queued',
      usageId: 'use_1',
      errorJson: null,
      terminalAt: null,
      updatedAt: '2026-12-24T08:00:00.000Z',
    },
    events: [{ seq: 1, type: 'task.created', payload: {}, createdAt: '2026-12-24T08:00:00.000Z' }],
    nextAfter: 1,
  })
  assert.equal(events?.events.length, 1)
  assert.equal(parseEventsEnvelope({ status: 'ok', job: {}, events: [], nextAfter: 0 }), undefined)
  assert.equal(parseFrameJobEvent({ seq: 1, type: 'task.created', payload: [] }), undefined)
})

test('SSE 分块解析、Last-Event-ID 与 after 游标', () => {
  const chunk = 'retry: 300\n\nid: 1\nevent: task\ndata: {"a":1}\n\nid: 2\nevent: end\ndata: {}\n\nid: 3'
  const first = parseSseFrames(chunk)
  assert.equal(first.frames.length, 2)
  assert.equal(first.frames[0]?.id, '1')
  assert.equal(first.frames[0]?.event, 'task')
  assert.equal(first.frames[0]?.data, '{"a":1}')
  assert.equal(first.frames[1]?.event, 'end')
  assert.equal(first.rest, 'id: 3')
  const second = parseSseFrames(`${first.rest}\nevent: task\ndata: x\n\n`)
  assert.equal(second.frames[0]?.id, '3')
  assert.equal(streamAfterQuery(0), '')
  assert.equal(streamAfterQuery(7), '?after=7')
  assert.deepEqual(streamHeaders(0), { Accept: 'text/event-stream' })
  assert.deepEqual(streamHeaders(7), { Accept: 'text/event-stream', 'Last-Event-ID': '7' })
})

test('事件合并去重、乱序按游标有序收敛且终态不回退', () => {
  const job = jobOf()
  const reduced = reduceFrameEvents({ job, events: [], lastSeq: 0, added: [] }, [
    eventOf(2, 'task.progress', { progress: 60 }),
    eventOf(1, 'task.progress', { progress: 20 }),
  ])
  assert.equal(reduced.job.progress, 60)
  assert.equal(reduced.job.status, 'running')
  assert.deepEqual(
    reduced.events.map((event) => event.seq),
    [1, 2],
  )
  assert.equal(reduced.lastSeq, 2)
  const duplicate = reduceFrameEvents(reduced, [eventOf(2, 'task.progress', { progress: 90 })])
  assert.equal(duplicate.added.length, 0)
  assert.equal(duplicate.job.progress, 60)
  const backward = applyFrameEvent(reduced.job, eventOf(3, 'task.progress', { progress: 10 }))
  assert.equal(backward.progress, 60)
  const terminal = applyFrameEvent(
    backward,
    eventOf(4, 'task.terminal', {
      status: 'succeeded',
      executionStatus: 'succeeded',
      progress: 100,
      usageId: 'use_1',
      output: {
        contentType: 'image/jpeg',
        byteSize: 128,
        sha256: 'd'.repeat(64),
        width: 1280,
        height: 720,
        objectVersion: 'out-1',
        sourceObjectVersion: 'source-cfr-a-v1',
        actual: FRAME_REQUEST_POINT,
      },
    }),
  )
  assert.equal(terminal.status, 'succeeded')
  assert.equal(terminal.progress, 100)
  assert.equal(terminal.output?.width, 1280)
  assert.equal(timeMs(terminal.output?.actual), 750)
  assert.equal(terminal.terminalAt, '2026-12-24T08:00:04.000Z')
  const lateProgress = applyFrameEvent(terminal, eventOf(5, 'task.progress', { progress: 5 }))
  assert.equal(lateProgress.status, 'succeeded')
  assert.equal(lateProgress.progress, 100)
  const lateFailure = applyFrameEvent(terminal, eventOf(6, 'task.failed', { code: 'LATE' }))
  assert.equal(lateFailure.status, 'succeeded')
  assert.equal(lateFailure.output?.contentType, 'image/jpeg')
  const merged = mergeEvents(
    [eventOf(1, 'task.created'), eventOf(4, 'task.terminal', { status: 'succeeded' })],
    [eventOf(4, 'task.terminal', { status: 'failed' }), eventOf(3, 'task.progress', { progress: 50 })],
  )
  assert.deepEqual(
    merged.events.map((event) => event.seq),
    [1, 3, 4],
  )
  assert.equal(merged.events.at(-1)?.payload.status, 'succeeded')
  assert.equal(merged.lastSeq, 4)
})

test('待核对、授权阻塞与恢复事件映射且终态状态标签一致', () => {
  const reviewing = applyFrameEvent(
    jobOf(),
    eventOf(1, 'task.review_required', {
      reason: 'timeout-or-unavailable',
      retryable: true,
      attempt: 2,
      maxAttempts: 4,
      nextAttemptAt: '2026-12-24T08:00:05.000Z',
    }),
  )
  assert.equal(reviewing.status, 'awaiting_verification')
  assert.equal(statusLabel(reviewing.status), '待核对')
  assert.equal(reviewing.error?.code, 'timeout-or-unavailable')
  assert.equal(reviewing.error?.lookupAttempts, 2)
  assert.equal(reviewing.error?.retryable, true)
  assert.equal(reviewing.progress, 0)
  const blocked = applyFrameEvent(
    jobOf({ executionId: null, executionStatus: null, status: 'authorization_blocked' }),
    eventOf(1, 'task.authorization_updated', {
      authorizationState: 'active',
      authorizationExpiresAt: '2030-01-01T00:00:00.000Z',
      restored: true,
    }),
  )
  assert.equal(blocked.status, 'ready')
  assert.equal(blocked.error, null)
  assert.equal(blocked.source.authorizationState, 'active')
  assert.equal(statusLabel('dispatching'), '待核对')
  assert.match(statusDescription('dispatching'), /不会因超时另发新单/u)
  assert.equal(isTerminalStatus('succeeded'), true)
  assert.equal(isTerminalStatus('awaiting_verification'), false)
  assert.equal(streamShouldStop('awaiting_verification'), true)
  assert.equal(streamShouldStop('accepted'), false)
  assert.equal(
    applyFrameEvent(reviewing, eventOf(2, 'task.lookup_found', { executionId: 'exe_2', status: 'queued' }))
      .status,
    'accepted',
  )
  assert.equal(
    applyFrameEvent(reviewing, eventOf(2, 'task.submitted', { executionId: 'exe_2', attempt: 2 }))
      .executionId,
    'exe_2',
  )
})

test('FRAME-03｜历史任务保留负起点、请求点和实际帧', () => {
  const mapping = {
    ...FRAME_MAPPING,
    sourceFirstPts: -960,
    frameIndex: 0,
    frameStartPts: -960,
    frameEndPts: -480,
  }
  const requestPoint = { ...FRAME_REQUEST_POINT, pts: -720 }
  const actual = { ...requestPoint, pts: -960 }
  const job = jobOf({
    intentContext: { ...jobOf().intentContext, mapping, requestPoint },
    output: { actual },
  })
  assert.deepEqual(job.intentContext.mapping, mapping)
  assert.deepEqual(job.intentContext.requestPoint, requestPoint)
  assert.deepEqual(job.output?.actual, actual)
})
