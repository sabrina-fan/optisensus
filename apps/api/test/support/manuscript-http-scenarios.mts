import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  manuscriptAnalysisOf,
  manuscriptDetailOf,
  manuscriptErrorCode,
  manuscriptStateOf,
  requestManuscript,
  uploadManuscriptImage,
  uploadManuscriptVideo,
  createManuscriptTarget,
  type ManuscriptTarget,
  type ManuscriptUpload,
} from './manuscript-http-flow.mts'
import {
  TIMELINE,
  BASE_CUES,
  insertionOf,
  payloadOf,
  segmentsOf,
} from './manuscript-http-scenario-fixtures.mts'
import { assertManuscriptAccessScenarios } from './manuscript-http-access-scenarios.mts'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import type { ManuscriptState } from '../../src/manuscript/types.ts'

async function assertRejectedInit(
  ctx: FlowContext,
  target: ManuscriptTarget,
  image: ManuscriptUpload,
  video: ManuscriptUpload,
): Promise<void> {
  const post = (body: unknown, path = '/init') =>
    requestManuscript(ctx, target.group, target.project.id, path, { method: 'POST', body })
  const earlySave = await post({ ...payloadOf(), expectedRevision: 0 }, '/revisions')
  assert.equal(earlySave.status, 409)
  assert.equal(manuscriptErrorCode(earlySave), 'MANUSCRIPT_NOT_INITIALIZED')
  const videoInsertion = await post(
    payloadOf({
      insertions: [{ assetId: video.asset.id, versionId: video.version.versionId, atSeconds: 1 }],
    }),
  )
  assert.equal(videoInsertion.status, 422)
  assert.equal(manuscriptErrorCode(videoInsertion), 'MANUSCRIPT_ASSET_UNSUPPORTED')
  const missing = await post(
    payloadOf({ insertions: [{ assetId: 'ast_missing', versionId: 'av_missing', atSeconds: 1 }] }),
  )
  assert.equal(missing.status, 404)
  assert.equal(manuscriptErrorCode(missing), 'MANUSCRIPT_ASSET_UNAVAILABLE')
  const badVersion = await post(
    payloadOf({
      insertions: [{ assetId: image.asset.id, versionId: 'av_wrong', atSeconds: 1 }],
    }),
  )
  assert.equal(badVersion.status, 404)
  assert.equal(manuscriptErrorCode(badVersion), 'MANUSCRIPT_ASSET_VERSION_UNAVAILABLE')
  const tampered = await post({ ...payloadOf(), workspaceId: target.group.workspaceId })
  assert.equal(tampered.status, 400)
  assert.equal(manuscriptErrorCode(tampered), 'MANUSCRIPT_INVALID_INPUT')
  const size = await post(payloadOf({ manuscript: { byteSize: 0 } }))
  assert.equal(size.status, 422)
  assert.equal(manuscriptErrorCode(size), 'MANUSCRIPT_FILE_SIZE_INVALID')
  const exceeded = await post(
    payloadOf({
      timeline: { fps: 30, frameCount: 90 },
      insertions: [insertionOf(image, 3)],
    }),
  )
  assert.equal(exceeded.status, 422)
  assert.equal(manuscriptErrorCode(exceeded), 'MANUSCRIPT_INSERTION_TIME_EXCEEDED')
  assert.equal((exceeded.body as { message?: string }).message, '截图时间超过配音时长，请修改后再生成。')
  const label = await post(payloadOf({ insertions: [insertionOf(image, 1, { label: '字'.repeat(33) })] }))
  assert.equal(label.status, 422)
  assert.equal(manuscriptErrorCode(label), 'MANUSCRIPT_INSERTION_LABEL_INVALID')
  const overlap = await post(
    payloadOf({
      insertions: [
        insertionOf(image, 1, { durationSeconds: 3 }),
        insertionOf(image, 2, { durationSeconds: 2 }),
      ],
    }),
  )
  assert.equal(overlap.status, 422)
  assert.equal(manuscriptErrorCode(overlap), 'MANUSCRIPT_INSERTION_OVERLAP')
}

async function assertInitialRevision(
  ctx: FlowContext,
  target: ManuscriptTarget,
  image: ManuscriptUpload,
): Promise<void> {
  const init = await requestManuscript(ctx, target.group, target.project.id, '/init', {
    method: 'POST',
    body: payloadOf({ insertions: [insertionOf(image, 1)] }),
  })
  const state = manuscriptStateOf(init, 201)
  assert.equal(state.initialized, true)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.revisions.length, 1)
  const detail = state.active
  assert.ok(detail)
  assert.equal(detail.summary.description, '初版原稿 · 自动匹配 · 插图 1 张')
  assert.equal(detail.snapshot.alignment.mode, 'aligned')
  assert.equal(detail.snapshot.punctuation.clean, true)
  assert.deepEqual(
    detail.snapshot.cues.map((cue) => [cue.text, cue.corrected, cue.edited]),
    [
      ['今天去公园，', true, false],
      ['看到一只猫。', true, false],
    ],
  )
  assert.equal(detail.summary.correctedCount, 2)
  assert.equal(detail.summary.editedCount, 0)
  assert.deepEqual(segmentsOf(detail.plan.segments), [
    ['source', 0, 30],
    ['insertion', 30, 127],
    ['source', 127, 150],
  ])
  const insertion = detail.plan.segments[1]
  assert.ok(insertion?.kind === 'insertion')
  assert.equal(insertion.label, '用户提供的截图')
  assert.equal(insertion.asset.assetId, image.asset.id)
  assert.equal(insertion.asset.versionId, image.version.versionId)
  assert.equal(insertion.startSeconds, 1)
  assert.equal(insertion.endSeconds, 4.233333)
  const duplicate = await requestManuscript(ctx, target.group, target.project.id, '/init', {
    method: 'POST',
    body: payloadOf(),
  })
  assert.equal(duplicate.status, 409)
  assert.equal(manuscriptErrorCode(duplicate), 'MANUSCRIPT_ALREADY_INITIALIZED')
}

async function assertAnalyze(ctx: FlowContext, target: ManuscriptTarget): Promise<void> {
  const body = {
    text: '今天去公园,看到一只猫。',
    timeline: TIMELINE,
    recognizedCues: BASE_CUES,
  }
  const analysis = manuscriptAnalysisOf(
    await requestManuscript(ctx, target.group, target.project.id, '/analyze', {
      method: 'POST',
      body,
    }),
  )
  assert.equal(analysis.mode, 'aligned')
  assert.equal(analysis.punctuation.clean, false)
  assert.deepEqual(
    analysis.punctuation.issues.map((issue) => [issue.kind, issue.char, issue.suggestion]),
    [['ascii-punctuation', ',', '，']],
  )
  assert.deepEqual(
    analysis.cues.map((cue) => cue.text),
    ['今天去公园,', '看到一只猫。'],
  )
  const mismatch = manuscriptAnalysisOf(
    await requestManuscript(ctx, target.group, target.project.id, '/analyze', {
      method: 'POST',
      body: { text: '完全不同的内容呀呀呀呀', timeline: TIMELINE, recognizedCues: BASE_CUES },
    }),
  )
  assert.equal(mismatch.mode, 'mismatch')
  assert.deepEqual(
    mismatch.cues.map((cue) => cue.text),
    ['今天去公圆', '看到一只猫'],
  )
}

async function saveRevisionOne(
  ctx: FlowContext,
  target: ManuscriptTarget,
  bars: ManuscriptUpload,
  cat: ManuscriptUpload,
): Promise<ManuscriptState> {
  return manuscriptStateOf(
    await requestManuscript(ctx, target.group, target.project.id, '/revisions', {
      method: 'POST',
      body: {
        ...payloadOf({
          finalCues: [{ id: 'cue_2', text: '看到一只小猫。' }],
          insertions: [
            insertionOf(cat, 1.25, { durationSeconds: 2, label: '第二张截图' }),
            insertionOf(bars, 4.5, { durationSeconds: 2, label: '第三张截图' }),
          ],
        }),
        expectedRevision: 0,
      },
    }),
    201,
  )
}

function assertRevisionOne(state: ManuscriptState): void {
  assert.equal(state.currentRevision, 1)
  assert.deepEqual(
    state.revisions.map((summary) => summary.revision),
    [1, 0],
  )
  const latest = state.active
  assert.ok(latest)
  assert.equal(latest.summary.kind, 'revision')
  assert.equal(latest.summary.description, '修订原稿 · 自动匹配 · 插图 2 张')
  assert.equal(latest.summary.editedCount, 1)
  assert.deepEqual(segmentsOf(latest.plan.segments), [
    ['source', 0, 38],
    ['insertion', 38, 98],
    ['source', 98, 135],
    ['insertion', 135, 150],
  ])
  assert.deepEqual(
    latest.snapshot.insertions.map((item) => [item.label, item.startFrame, item.endFrame]),
    [
      ['第二张截图', 38, 98],
      ['第三张截图', 135, 150],
    ],
  )
  assert.equal(latest.snapshot.cues[1]?.text, '看到一只小猫。')
  assert.equal(latest.snapshot.cues[1]?.edited, true)
}

async function assertOriginalRevision(ctx: FlowContext, target: ManuscriptTarget): Promise<void> {
  const original = manuscriptDetailOf(
    await requestManuscript(ctx, target.group, target.project.id, '/revisions/0'),
  )
  assert.equal(original.revision, 0)
  assert.equal(original.plan.segments[1]?.kind, 'insertion')
  assert.equal(original.plan.segments[1]?.fromFrame, 30)
  assert.equal(original.snapshot.cues[1]?.text, '看到一只猫。')
}

async function saveRevisionTwoAndRejectStale(ctx: FlowContext, target: ManuscriptTarget): Promise<void> {
  const save = (body: unknown) =>
    requestManuscript(ctx, target.group, target.project.id, '/revisions', { method: 'POST', body })
  const revisionTwo = manuscriptStateOf(
    await save({
      ...payloadOf({ finalCues: [{ id: 'cue_1', text: '今天去公园。' }] }),
      expectedRevision: 1,
    }),
    201,
  )
  assert.equal(revisionTwo.currentRevision, 2)
  assert.equal(revisionTwo.revisions.length, 3)
  assert.equal(revisionTwo.active?.summary.insertionCount, 0)
  assert.equal(revisionTwo.active?.snapshot.cues[0]?.text, '今天去公园。')
  assert.equal(revisionTwo.active?.snapshot.cues[0]?.edited, true)
  assert.deepEqual(segmentsOf(revisionTwo.active?.plan.segments ?? []), [['source', 0, 150]])
  const stale = await save({ ...payloadOf(), expectedRevision: 1 })
  assert.equal(stale.status, 409)
  assert.equal(manuscriptErrorCode(stale), 'MANUSCRIPT_REVISION_STALE')
  assert.match(JSON.stringify(stale.body), /请重新打开后修改/u)
  const unchanged = manuscriptStateOf(await requestManuscript(ctx, target.group, target.project.id, ''), 200)
  assert.equal(unchanged.currentRevision, 2)
  assert.equal(unchanged.revisions.length, 3)
}

async function assertRevisionFlow(
  ctx: FlowContext,
  target: ManuscriptTarget,
  bars: ManuscriptUpload,
  cat: ManuscriptUpload,
): Promise<void> {
  const revisionOne = await saveRevisionOne(ctx, target, bars, cat)
  assertRevisionOne(revisionOne)
  await assertOriginalRevision(ctx, target)
  await saveRevisionTwoAndRejectStale(ctx, target)
}

async function assertConcurrentSaves(
  ctx: FlowContext,
  target: ManuscriptTarget,
  bars: ManuscriptUpload,
  cat: ManuscriptUpload,
): Promise<void> {
  const save = (finalCues: { id: string; text: string }[], insertion: ManuscriptUpload) =>
    requestManuscript(ctx, target.group, target.project.id, '/revisions', {
      method: 'POST',
      body: {
        ...payloadOf({ finalCues, insertions: [insertionOf(insertion, 1)] }),
        expectedRevision: 2,
      },
    })
  const responses = await Promise.all([
    save([{ id: 'cue_1', text: '并发甲' }], bars),
    save([{ id: 'cue_1', text: '并发乙' }], cat),
  ])
  const statuses = responses.map((response) => response.status).sort((a, b) => a - b)
  assert.deepEqual(statuses, [201, 409])
  const winner = responses.find((response) => response.status === 201)
  const loser = responses.find((response) => response.status === 409)
  assert.ok(winner)
  assert.ok(loser)
  assert.equal(manuscriptErrorCode(loser), 'MANUSCRIPT_REVISION_STALE')
  const state = manuscriptStateOf(winner, 201)
  assert.equal(state.currentRevision, 3)
  assert.equal(state.revisions.length, 4)
  assert.deepEqual(segmentsOf(state.active?.plan.segments ?? []), [
    ['source', 0, 30],
    ['insertion', 30, 127],
    ['source', 127, 150],
  ])
  const historical = manuscriptDetailOf(
    await requestManuscript(ctx, target.group, target.project.id, '/revisions/1'),
  )
  assert.equal(historical.revision, 1)
  assert.equal(historical.summary.insertionCount, 2)
  assert.deepEqual(segmentsOf(historical.plan.segments), [
    ['source', 0, 38],
    ['insertion', 38, 98],
    ['source', 98, 135],
    ['insertion', 135, 150],
  ])
  const missing = await requestManuscript(ctx, target.group, target.project.id, '/revisions/99')
  assert.equal(missing.status, 404)
  assert.equal(manuscriptErrorCode(missing), 'MANUSCRIPT_REVISION_NOT_FOUND')
  const invalid = await requestManuscript(ctx, target.group, target.project.id, '/revisions/abc')
  assert.equal(invalid.status, 400)
  assert.equal(manuscriptErrorCode(invalid), 'MANUSCRIPT_INVALID_INPUT')
}

export async function runManuscriptHttpScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const ctx: FlowContext = {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
  const target = await createManuscriptTarget(ctx, 'msmain')
  const bars = await uploadManuscriptImage(ctx, target, 31, '插图 bars')
  const cat = await uploadManuscriptImage(ctx, target, 32, '插图 cat')
  const video = await uploadManuscriptVideo(ctx, target)
  const empty = manuscriptStateOf(await requestManuscript(ctx, target.group, target.project.id, ''), 200)
  assert.deepEqual(empty, { initialized: false, currentRevision: null, revisions: [], active: null })
  await assertRejectedInit(ctx, target, bars, video)
  await assertInitialRevision(ctx, target, bars)
  await assertAnalyze(ctx, target)
  await assertRevisionFlow(ctx, target, bars, cat)
  await assertConcurrentSaves(ctx, target, bars, cat)
  await assertManuscriptAccessScenarios(ctx, target)
}
