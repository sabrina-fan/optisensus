import assert from 'node:assert/strict'
import { after, before, test, type TestContext } from 'node:test'
import { emptyStudioState } from '../src/books/studio-constants.ts'
import { draftWithSource } from './book-studio-source-fixture.mts'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import { importBook } from './support/book-http-client.mts'
import { sixPagePdf } from './support/book-pdf-fixture.mts'
import {
  createDeliveryGroup,
  handoffPayloadOf,
  handoffResultOf,
  targetEditorOf,
} from './support/editor-delivery-fixtures.mts'
import { editorContext, requestEditor } from './support/editor-http-flow.mts'
import { syntheticNarratedVideo } from './support/sound-http-fixtures.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { independentOutputCheck } from './support/sound-http-mode-checks.mts'
import { ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import {
  exportSoundRevision,
  soundExportOf,
  requestSound,
  saveSoundRevision,
  soundStateOf,
} from './support/sound-http-flow.mts'

const { connectBookStore } = (await import(
  new URL('../dist/book-store.js', import.meta.url).href
)) as typeof import('../src/book-store.ts')

let env: Awaited<ReturnType<typeof startApiHttpTestEnvironment>>
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'bookshots',
    label: '手工图书交接',
    readGrantTtlSeconds: 600,
    extraEnv: {
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
    partSizeBytes: 1024 * 1024,
  })
})
after(async () => env?.stop())
async function setup(t: TestContext, label: string) {
  const ctx = editorContext(env)
  const { group, project } = await createDeliveryGroup(ctx, label)
  const book = await importBook(ctx, group, sixPagePdf(), 'shots.pdf')
  const { asset, version } = await uploadNewAsset(ctx, group, project, {
    fileName: 'film.mp4',
    contentType: 'video/mp4',
    bytes: syntheticNarratedVideo(),
    name: '两秒长镜',
    category: 'video',
    purpose: 'source',
  })
  const store = await connectBookStore(env.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!)
  t.after(() => store.disconnect())
  const scope = { workspaceId: group.workspaceId, ownerNamespace: group.namespace, workbench: 'cy' as const }
  const draft = draftWithSource('film-long', false)
  draft.scenes = [{ ...draft.scenes[0]!, from: 0, to: 60 }]
  draft.locked = { ...draft.locked!, frames: 60, duration: 2 }
  const film = {
    ...draft.exports[0]!,
    filmVersionId: version.versionId,
    sha256: version.sha256,
    width: 320,
    height: 180,
    frames: 60,
    duration: 2,
    motionCheck: { unique: 1, scenes: 1, palette: 1 },
  }
  draft.exports = [film]
  const save = (expected: number) =>
    store.saveStudio(scope, book.id, expected, { ...emptyStudioState(), drafts: [draft] })
  await save(0)
  const body = {
    ...handoffPayloadOf({
      kind: 'book-draft',
      sourceId: film.id,
      sourceVersion: film.revision,
      sourceTitle: book.title,
      asset,
      version,
      bookId: book.id,
    }),
    height: 180,
    fps: 30,
    frameCount: 60,
  }
  const submit = (patch: Partial<typeof body> = {}, projectId = project.id) =>
    requestEditor(ctx, group, projectId, '/handoffs', { method: 'POST', body: { ...body, ...patch } })
  return { ctx, group, submit, draft, film, save, body }
}

test('CY-014/016 图书成片手工交接后按真实长镜静音，保存重开不截断配乐', async (t) => {
  const { ctx, group, submit } = await setup(t, 'long')
  const created = handoffResultOf(await submit(), 201)
  const target = targetEditorOf(group, created)
  const saved = soundStateOf(
    await saveSoundRevision(ctx, target, {
      expectedRevision: 0,
      editorRevision: 0,
      profile: 'natural',
      mutedShots: [0],
    }),
    201,
  )
  const reopened = soundStateOf(await requestSound(ctx, group, target.project.id, ''))
  const plan = reopened.active!.snapshot
  assert.deepEqual(plan, saved.active!.snapshot)
  assert.equal(plan.music.samples, 96000)
  assert.deepEqual(
    plan.cues.map((c) => c.frame),
    [],
  )
  assert.deepEqual(
    plan.shots.map((s) => [s.fromFrame, s.toFrame, s.muted]),
    [[0, 60, true]],
  )

  const output = soundExportOf(await exportSoundRevision(ctx, target, 1))
  const mix = output.result.mix
  assert.equal(mix.foley.present, false)
  assert.equal(mix.music.present, true)
  assert.equal(mix.music.samples, 96000)
  assert.equal(mix.voicePreserved, true)
  await independentOutputCheck(output)
})

test('手工交接重放只复用原项目、原书和原成片，改稿不能改写首版', async (t) => {
  const { ctx, group, submit, draft, save, body } = await setup(t, 'replay')
  const original = handoffResultOf(await submit(), 201)
  draft.revision++
  draft.scenes = []
  await save(1)
  const replay = handoffResultOf(await submit(), 200)
  assert.equal(replay.reused, true)
  assert.deepEqual(replay.handoff, original.handoff)
  const state = soundStateOf(await requestSound(ctx, group, original.project.id, ''))
  assert.deepEqual(
    state.plan?.shots.map((s) => s.toFrame),
    [60],
  )
  const other = await createNamedProject(ctx, group, '另一工程')
  for (const request of [
    () => submit({}, other.id),
    () => submit({ bookId: 'different-book' }),
    () => submit({ sourceAsset: { ...body.sourceAsset, versionId: 'different-version' } }),
    () => submit({ fps: 24 }),
  ]) {
    assert.equal((await request()).status, 409)
  }
})

test('缺少原修订的旧成片不借用新分镜，伪造来源或时间轴不能登记', async (t) => {
  const { submit, draft, save, film } = await setup(t, 'history')
  draft.revision++
  await save(1)
  for (const patch of [{ sourceVersion: draft.revision }, { frameCount: 61 }, { fps: 24 }, { height: 181 }]) {
    assert.equal((await submit(patch)).status, 409)
  }
  const old = handoffResultOf(await submit(), 201)
  assert.equal('bookShotEnds' in old.handoff.metadata, false)
  assert.equal(old.handoff.sourceVersion, film.revision)
})

test('同书其他成片编号、摘要不符或镜界不连续均不可冒用，拒绝后仍可正确交接', async (t) => {
  const { submit, draft, save, film, group, ctx } = await setup(t, 'identity')
  const other = { ...film, id: 'other-film', filmVersionId: 'other-version' }
  draft.exports = [{ ...film, filmVersionId: other.filmVersionId }]
  await save(1)
  assert.equal((await submit()).status, 409)
  draft.exports = [{ ...film, sha256: 'a'.repeat(64) }]
  await save(2)
  assert.equal((await submit()).status, 409)
  draft.exports = [film, other]
  draft.scenes[0]!.from = 1
  await save(3)
  assert.equal((await submit()).status, 409)
  draft.scenes[0]!.from = 0
  await save(4)
  assert.equal((await submit({ sourceId: other.id })).status, 409)
  const created = handoffResultOf(await submit({ sourceId: draft.id }), 201)
  const state = soundStateOf(await requestSound(ctx, group, created.project.id, ''))
  assert.deepEqual(
    state.plan?.shots.map((shot) => shot.toFrame),
    [60],
  )
})
