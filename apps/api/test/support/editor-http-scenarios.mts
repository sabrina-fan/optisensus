import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  createEditorGroup,
  editorContext,
  editorDetailOf,
  editorStateOf,
  errorCodeOf,
  initEditor,
  requestEditor,
  saveEditorRevision,
  uploadEditorImage,
  uploadEditorVideo,
  type EditorDetailView,
  type EditorGroup,
  type EditorStateView,
} from './editor-http-flow.mts'
import {
  replacementOf,
  type EditorScenarioSetup,
  type UploadedEditorImage,
  type UploadedEditorSource,
} from './editor-http-scenario-shared.mts'
import { assertAccessBoundaries, assertStaleAndConcurrency } from './editor-http-scenarios-lifecycle.mts'

async function prepareEditor(ctx: FlowContext): Promise<{
  target: EditorGroup
  source: UploadedEditorSource
  image: UploadedEditorImage
}> {
  const target = await createEditorGroup(ctx, 'edmain')
  const source = await uploadEditorVideo(ctx, target)
  const image = await uploadEditorImage(ctx, target, 21)
  return { target, source, image }
}

async function rejectInvalidInit(
  ctx: FlowContext,
  target: EditorGroup,
  source: UploadedEditorSource,
  image: UploadedEditorImage,
): Promise<void> {
  const before = await requestEditor(ctx, target.group, target.project.id, '')
  const empty = editorStateOf(before, 200)
  assert.deepEqual(empty, { initialized: false, currentRevision: null, revisions: [], active: null })
  const earlySave = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [],
    subtitles: [],
  })
  assert.equal(earlySave.status, 409)
  assert.equal(errorCodeOf(earlySave), 'EDITOR_NOT_INITIALIZED')
  const imageSource = await initEditor(ctx, target, {
    source: { assetId: image.asset.id, versionId: image.version.versionId },
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    subtitles: [],
  })
  assert.equal(imageSource.status, 422)
  assert.equal(errorCodeOf(imageSource), 'EDITOR_SOURCE_UNSUPPORTED')
  const tampered = await requestEditor(ctx, target.group, target.project.id, '/init', {
    method: 'POST',
    cookie: target.group.account.cookie,
    body: {
      source: { assetId: source.asset.id, versionId: source.version.versionId },
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 60,
      subtitles: [],
      workspaceId: target.group.workspaceId,
    },
  })
  assert.equal(tampered.status, 400)
  assert.equal(errorCodeOf(tampered), 'EDITOR_INVALID_INPUT')
}

function assertInitialSummary(detail: EditorDetailView, source: UploadedEditorSource): void {
  assert.equal(detail.revision, 0)
  assert.equal(detail.summary.kind, 'initial')
  assert.equal(detail.summary.description, '初版时间线 · 保留原音轨')
  assert.equal(detail.summary.durationSeconds, 2)
  assert.equal(detail.summary.width, 1080)
  assert.equal(detail.summary.height, 1920)
  assert.equal(detail.summary.fps, 30)
  assert.equal(detail.summary.frameCount, 60)
  assert.equal(detail.summary.source.assetId, source.asset.id)
  assert.equal(detail.summary.source.versionId, source.version.versionId)
  assert.equal(detail.summary.audio.assetId, source.asset.id)
  assert.equal(detail.summary.audio.versionId, source.version.versionId)
  assert.equal(detail.summary.audio.fileName, 'source.mp4')
  assert.equal(detail.summary.audio.preserved, true)
  assert.equal(detail.summary.replacementCount, 0)
  assert.equal(detail.summary.subtitleCount, 1)
  assert.equal(detail.snapshot.source.nodeId, 'video-main')
}

function assertInitialPreview(detail: EditorDetailView, source: UploadedEditorSource): string {
  assert.equal(detail.preview.durationSeconds, 2)
  assert.deepEqual(
    detail.preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [['source', 0, 60]],
  )
  assert.equal(detail.preview.segments[0]?.asset.assetId, source.asset.id)
  assert.equal(detail.preview.subtitles[0]?.text, '开场口播')
  assert.equal(detail.preview.subtitles[0]?.endSeconds, 0.8)
  const subtitleId = detail.preview.subtitles[0]?.id
  assert.ok(subtitleId?.startsWith('sub_'))
  return subtitleId
}

async function assertDuplicateInitRejected(
  ctx: FlowContext,
  target: EditorGroup,
  source: UploadedEditorSource,
): Promise<void> {
  const duplicate = await initEditor(ctx, target, {
    source: { assetId: source.asset.id, versionId: source.version.versionId },
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    subtitles: [],
  })
  assert.equal(duplicate.status, 409)
  assert.equal(errorCodeOf(duplicate), 'EDITOR_ALREADY_INITIALIZED')
  const afterDuplicate = editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  assert.equal(afterDuplicate.currentRevision, 0)
  assert.equal(afterDuplicate.revisions.length, 1)
}

async function initializeEditor(ctx: FlowContext): Promise<EditorScenarioSetup> {
  const { target, source, image } = await prepareEditor(ctx)
  await rejectInvalidInit(ctx, target, source, image)
  const init = await initEditor(ctx, target, {
    source: { assetId: source.asset.id, versionId: source.version.versionId },
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    subtitles: [{ fromFrame: 0, toFrame: 24, text: '开场口播' }],
  })
  const state = editorStateOf(init, 201)
  assert.equal(state.initialized, true)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.revisions.length, 1)
  const detail = state.active
  assert.ok(detail)
  assertInitialSummary(detail, source)
  const subtitleId = assertInitialPreview(detail, source)
  await assertDuplicateInitRejected(ctx, target, source)
  return { ctx, target, source, image, initialAudio: detail.summary.audio, initialSubtitleId: subtitleId }
}

function assertRevisionOneState(state: EditorStateView): EditorDetailView {
  assert.equal(state.currentRevision, 1)
  assert.equal(state.revisions.length, 2)
  assert.deepEqual(
    state.revisions.map((summary) => summary.revision),
    [1, 0],
  )
  const latest = state.active
  assert.ok(latest)
  return latest
}

function assertRevisionOneSummary(latest: EditorDetailView, setup: EditorScenarioSetup): void {
  assert.equal(latest.revision, 1)
  assert.equal(latest.summary.kind, 'revision')
  assert.equal(latest.summary.description, '替换首秒 · 保留原音轨')
  assert.equal(latest.summary.replacementCount, 1)
  assert.equal(latest.summary.subtitleCount, 2)
  assert.deepEqual(latest.summary.audio, setup.initialAudio)
  assert.deepEqual(latest.summary.replacements[0], {
    fromFrame: 0,
    toFrame: 30,
    startSeconds: 0,
    endSeconds: 1,
    assetId: setup.image.asset.id,
    versionId: setup.image.version.versionId,
    name: setup.image.asset.name,
    kind: 'image',
  })
}

function assertRevisionOneSnapshot(
  latest: EditorDetailView,
  setup: EditorScenarioSetup,
  initial: EditorDetailView,
): void {
  assert.deepEqual(latest.snapshot.audio, setup.initialAudio)
  assert.deepEqual(latest.snapshot.source.asset, initial.snapshot.source.asset)
  assert.equal(latest.snapshot.source.asset.assetId, setup.source.asset.id)
  assert.equal(latest.snapshot.replacements.length, 1)
  assert.equal(latest.snapshot.replacements[0]?.nodeId, 'video-main')
  assert.equal(latest.snapshot.replacements[0]?.instance, 'main')
  assert.equal(latest.snapshot.replacements[0]?.asset.assetId, setup.image.asset.id)
  assert.equal(latest.snapshot.subtitles[0]?.id, setup.initialSubtitleId)
  assert.equal(latest.snapshot.subtitles[0]?.text, '换首秒后的开场')
}

function assertRevisionOnePreview(latest: EditorDetailView, setup: EditorScenarioSetup): void {
  assert.equal(latest.preview.revision, 1)
  assert.deepEqual(latest.preview.audio, setup.initialAudio)
  assert.deepEqual(
    latest.preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['replacement', 0, 30],
      ['source', 30, 60],
    ],
  )
  assert.equal(latest.preview.segments[0]?.asset.assetId, setup.image.asset.id)
  assert.equal(latest.preview.segments[0]?.endSeconds, 1)
  assert.equal(latest.preview.segments[1]?.asset.assetId, setup.source.asset.id)
  assert.equal(latest.preview.subtitles.length, 2)
  assert.equal(latest.preview.subtitles[1]?.text, '保留后半段')
}

function assertRevisionZeroPreserved(older: EditorDetailView): void {
  assert.equal(older.revision, 0)
  assert.equal(older.summary.description, '初版时间线 · 保留原音轨')
  assert.equal(older.snapshot.replacements.length, 0)
  assert.equal(older.snapshot.subtitles.length, 1)
  assert.deepEqual(
    older.preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [['source', 0, 60]],
  )
  assert.equal(older.preview.subtitles[0]?.text, '开场口播')
}

async function saveFirstSecondRevision(setup: EditorScenarioSetup): Promise<string> {
  const { ctx, target, initialSubtitleId } = setup
  const initial = editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/0'))
  const saved = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [replacementOf(setup.image, 0, 30)],
    subtitles: [
      { id: initialSubtitleId, fromFrame: 0, toFrame: 30, text: '换首秒后的开场' },
      { fromFrame: 30, toFrame: 60, text: '保留后半段' },
    ],
  })
  const latest = assertRevisionOneState(editorStateOf(saved, 201))
  assertRevisionOneSummary(latest, setup)
  assertRevisionOneSnapshot(latest, setup, initial)
  assertRevisionOnePreview(latest, setup)
  const older = editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/0'))
  assertRevisionZeroPreserved(older)
  return JSON.stringify({ initial: initial.snapshot, latest: latest.snapshot })
}

function saveEditorReview(
  ctx: FlowContext,
  target: EditorGroup,
  expectedRevision: number,
  replacements: { fromFrame: number; toFrame: number; assetId: string; versionId: string }[],
  subtitles: { id?: string; fromFrame: number; toFrame: number; text: string }[],
) {
  return saveEditorRevision(ctx, target, { expectedRevision, replacements, subtitles })
}

async function assertRejections(setup: EditorScenarioSetup, snapshots: string): Promise<void> {
  const { ctx, target, image } = setup
  const base = { expectedRevision: 1, subtitles: [] }
  const overlap = await saveEditorRevision(ctx, target, {
    ...base,
    replacements: [replacementOf(image, 0, 30), replacementOf(image, 20, 40)],
  })
  assert.equal(overlap.status, 400)
  assert.equal(errorCodeOf(overlap), 'EDITOR_REPLACEMENT_OVERLAP')
  assert.match(JSON.stringify(overlap.body), /不能重叠/u)
  const outOfBounds = await saveEditorRevision(ctx, target, {
    ...base,
    replacements: [replacementOf(image, 30, 61)],
  })
  assert.equal(outOfBounds.status, 400)
  assert.equal(errorCodeOf(outOfBounds), 'EDITOR_REPLACEMENT_INVALID')
  const missingAsset = await saveEditorRevision(ctx, target, {
    ...base,
    replacements: [{ fromFrame: 30, toFrame: 45, assetId: 'ast_missing', versionId: 'av_missing' }],
  })
  assert.equal(missingAsset.status, 404)
  assert.equal(errorCodeOf(missingAsset), 'EDITOR_ASSET_UNAVAILABLE')
  const partialTiming = await saveEditorRevision(ctx, target, {
    ...base,
    replacements: [
      {
        ...replacementOf(image, 30, 45),
        sourceIn: 3,
      },
    ],
  })
  assert.equal(partialTiming.status, 422)
  assert.equal(errorCodeOf(partialTiming), 'EDITOR_REPLACEMENT_ASSET_INVALID')
  const blankSubtitle = await saveEditorReview(
    ctx,
    target,
    1,
    [replacementOf(image, 30, 45)],
    [{ fromFrame: 0, toFrame: 30, text: '   ' }],
  )
  assert.equal(blankSubtitle.status, 400)
  assert.equal(errorCodeOf(blankSubtitle), 'EDITOR_SUBTITLE_INVALID')
  const state = editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  assert.equal(state.currentRevision, 1)
  assert.equal(state.revisions.length, 2)
  assert.equal(state.revisions[0]?.replacementCount, 1)
  const parsed = JSON.parse(snapshots) as { initial: unknown; latest: unknown }
  assert.deepEqual(state.active?.snapshot, parsed.latest)
  assert.deepEqual(
    editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/0')).snapshot,
    parsed.initial,
  )
}

export async function runEditorRevisionScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const ctx = editorContext(env)
  const setup = await initializeEditor(ctx)
  const snapshots = await saveFirstSecondRevision(setup)
  await assertRejections(setup, snapshots)
  await assertStaleAndConcurrency(setup, snapshots)
  await assertAccessBoundaries(setup)
}
