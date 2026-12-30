import { revokeEntitlement } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { finalizeStudioDraft, importStudioBook, snapshotStudio } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  createCreation,
  creationRunOf,
  getCreationBatch,
  retryCreationBatch,
  batchOf,
  creationResponseBody,
  createDraftWithAudio,
  creationBookOf,
  planCreation,
} from './support/book-studio-creation-http-support.mts'
import { creationDraftOf } from './support/book-studio-creation-evidence-assert.mts'
import { assertError, verifyPlayableFilm } from './support/book-studio-http-assert.mts'
import {
  actorOf,
  cancelLibraryOk,
  createLibraryFixture,
  createSecondProject,
  uploadNewVideo,
  prepareLibraryOk,
  commitLibraryOk,
  deleteLibrary,
} from './support/library-http-fixtures.mts'

function marker(dir: string) {
  const path = join(dir, 'flip.mp4')
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=magenta:s=480x640:r=30:d=5',
      '-vf',
      "drawbox=x=15:y=30:w=160:h=280:color=black:t=fill:enable='lt(mod(n,30),15)'",
      '-c:v',
      'libx264',
      '-threads',
      '1',
      path,
    ],
    { timeout: 15000 },
  )
  return readFileSync(path)
}
function verifyFrames(dir: string, bytes: Buffer, matched: boolean) {
  const film = join(dir, 'film.mp4')
  writeFileSync(film, bytes)
  const rgb = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-threads',
      '1',
      '-i',
      film,
      '-vf',
      'scale=18:32',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-',
    ],
    { timeout: 30000 },
  )
  const stride = 18 * 32 * 3
  assert.equal(rgb.length, 252 * stride)
  const areas: number[] = []
  for (let i = 0; i < 252; i++) {
    let hits = 0
    for (let j = i * stride; j < (i + 1) * stride; j += 3)
      if (rgb[j]! > 190 && rgb[j + 1]! < 80 && rgb[j + 2]! > 190) hits++
    if (i >= 180) areas.push(hits)
    assert.equal(hits > 25, matched && i >= 180, '翻书画面帧 ' + i)
  }
  if (matched) assert.ok(Math.max(...areas) - Math.min(...areas) > 12, '镜内实拍必须随源帧变化')
}

async function setup(t: import('node:test').TestContext, script = '今天天气很好。今天翻书很好。') {
  const dir = mkdtempSync(join(tmpdir(), 'cy-flip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const fixture = await createLibraryFixture(ctx, 'flip')
  const { group, project } = fixture
  const actor = actorOf(fixture)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id, undefined, script)
  const request = { mode: 'pick', styleIds: ['STY-02'] }
  const start = h.platform.holdEvents.length
  const item = await uploadNewVideo(ctx, actor, {
    bytes: marker(dir),
    bookId: book.id,
    relativePath: '翻书/实拍.mp4',
  })
  const versions = new Set(h.platform.holdEvents.slice(start).map((e) => e.versionId))
  assert.equal(versions.size, 1)
  const prepare = () =>
    prepareLibraryOk(ctx, actor, {
      bookId: book.id,
      fps: 30,
      scenes: [{ kind: 'book', text: '翻书', from: 0, to: 72 }],
    })
  const job = await prepare()
  assert.equal(job.shots[0]?.itemId, item.id)
  await commitLibraryOk(ctx, actor, job.id)
  return {
    versions,
    dir,
    h,
    ctx,
    fixture,
    group,
    project,
    actor,
    book,
    script,
    draft,
    request,
    item,
    prepare,
  }
}

test('图书首片只接同项目同书已提交实拍，重放不增片，删除后不能复用缓存', { timeout: 230000 }, async (t) => {
  const { dir, h, ctx, fixture, group, project, actor, book, script, draft, request, item, prepare } =
    await setup(t)
  const other = await createSecondProject(ctx, fixture, '隔离项目')
  const plan = (footageProjectId: unknown) =>
    planCreation(ctx, group, book.id, draft.id, { ...request, footageProjectId })
  assert.equal((await plan(project.id)).status, 200)
  assert.equal((await plan('prj_missing')).status, 409)
  for (const bad of ['', null, 1, '../bad']) assertError(await plan(bad), 400, 'INVALID_BOOK_INPUT')
  const batch = (batchId: string, footageProjectId: string) =>
    batchCreation(ctx, group, book.id, {
      batchId,
      enroll: false,
      items: [{ draftId: draft.id, ...request, footageProjectId }],
    })
  const read = async () =>
    creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  const render = async (id: string, projectId: string, matched: boolean) => {
    const entry = batchOf(creationResponseBody(await batch(id, projectId))).items[0]!
    assert.equal(entry.status, 'completed', JSON.stringify(entry))
    const saved = await read()
    assert.equal(saved.script, script)
    verifyFrames(dir, await verifyPlayableFilm(saved.exports.at(-1)!, draft.revision, 1), matched)
  }
  await render('another', other.target.projectId, false)
  const busy = await prepare()
  await render('pending', project.id, false)
  await cancelLibraryOk(ctx, actor, busy.id)
  await render('approved', project.id, true)
  assert.equal((await batch('approved', project.id)).status, 200)
  assertError(await batch('approved', other.target.projectId), 409, 'BOOK_CREATION_BATCH_CONFLICT')
  assert.equal((await read()).exports.length, 3)
  const restored = batchOf(creationResponseBody(await getCreationBatch(ctx, group, book.id, 'approved')))
    .items[0]!
  assert.equal(restored.request.footageProjectId, project.id)
  assert.equal(restored.attempts, 1)
  assert.equal(restored.exportId, (await read()).exports.at(-1)!.id)
  assert.ok((await deleteLibrary(ctx, actor, item.id)).status < 300)
  assertError(
    await finalizeStudioDraft(ctx, group, book.id, draft.id),
    409,
    'BOOK_CREATION_SOURCE_UNAVAILABLE',
  )
  assert.equal((await read()).exports.length, 3)
  await revokeEntitlement(ctx, group.account.cookie, group.workspaceId, 'cy')
  const grants = h.platform.readGrants.length
  assert.equal((await batch('approved', project.id)).status, 403)
  assert.equal((await plan(project.id)).status, 403)
  assert.equal(h.platform.readGrants.length, grants)
})

test('排版失败后同名实拍换版，旧批次补交不换料也不出片', { timeout: 120000 }, async (t) => {
  const { h, ctx, group, project, actor, book, draft, request, item, dir } = await setup(t)
  const batchId = 'stale-flip'
  h.platform.failNext('writeComplete')
  const first = batchOf(
    creationResponseBody(
      await batchCreation(ctx, group, book.id, {
        batchId,
        enroll: false,
        items: [{ draftId: draft.id, ...request, footageProjectId: project.id }],
      }),
    ),
  ).items[0]!
  assert.equal(first.status, 'failed')
  assert.equal(first.stage, 'layouts')
  const changed = await uploadNewVideo(ctx, actor, {
    relativePath: item.relativePath,
    bookId: book.id,
    bytes: Buffer.concat([readFileSync(join(dir, 'flip.mp4')), Buffer.from('new-v2')]),
  })
  assert.equal(changed.id, item.id)
  assert.notEqual(changed.sha256, item.sha256)
  const next = batchOf(creationResponseBody(await retryCreationBatch(ctx, group, book.id, batchId))).items[0]!
  assert.equal(next.errorCode, 'BOOK_CREATION_SOURCE_UNAVAILABLE')
  assert.deepEqual(next.plan, first.plan)
  const saved = creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  assert.equal(saved.exports.length, 0)
})

test('同项目已提交翻书但口播无对应镜头，回退与缺省旧稿逐帧相同', { timeout: 180000 }, async (t) => {
  const { h, ctx, group, project, book, draft, request, dir, versions, script } = await setup(
    t,
    '今天天气很好。今天天气很好。',
  )
  const read = async () =>
    creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  const render = async (fields: Record<string, unknown>) => {
    const response = await createCreation(ctx, group, book.id, draft.id, fields)
    const run = creationRunOf(creationResponseBody(response))
    assert.deepEqual(run.request, fields)
    const saved = await read()
    assert.equal(saved.script, script)
    const bytes = await verifyPlayableFilm(saved.exports.at(-1)!, draft.revision, 1)
    verifyFrames(dir, bytes, false)
    const frames = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-threads', '1', '-i', join(dir, 'film.mp4'), '-map', '0:v:0', '-f', 'framemd5', '-'],
      { timeout: 30000 },
    )
    return { run, frames }
  }
  const legacy = await render(request)
  const miss = await render({ ...request, footageProjectId: project.id })
  assert.equal(legacy.run.render?.footage, undefined)
  assert.deepEqual(miss.run.render?.footage, [])
  assert.deepEqual(miss.frames, legacy.frames)
  const reads = h.platform.readGrants.filter((e) => versions.has(e.versionId))
  assert.equal(reads.length, 0)
  assert.equal((await read()).exports.length, 2)
  console.log('无匹配和缺省各252帧，逐帧摘要相同，素材读取授权', reads.length)
})
