import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import {
  requestSound,
  createSoundFixture,
  saveSoundRevision,
  soundContextOf,
  soundStateOf,
  soundExportOf,
  exportSoundRevision,
} from './support/sound-http-flow.mts'
import { independentOutputCheck } from './support/sound-http-mode-checks.mts'
import { independentDecodeAudio } from './support/sound-http-media.mts'
import { deliveryMedia } from './support/editor-delivery-media.mts'
import { assetsPath, referenceOf, uploadNewAsset } from './support/assets-http-flow.mts'
import { replacementOf } from './support/editor-http-scenario-shared.mts'
import { requestEditor, saveEditorRevision } from './support/editor-http-flow.mts'
import {
  exportOf,
  itemOf,
  downloadExportItem,
  handoffResultOf,
  targetEditorOf,
  type ExportView,
} from './support/editor-delivery-fixtures.mts'
import { importBook } from './support/book-http-client.mts'
import { sixPagePdf } from './support/book-pdf-fixture.mts'

const hash = (pcm: Float32Array) => createHash('sha256').update(pcm).digest('hex')

async function setup(t: TestContext) {
  const env = await startApiHttpTestEnvironment({
    batch: 'bookaudio',
    label: '图书工程混音',
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  t.after(() => env.stop())
  const ctx = soundContextOf(env)
  const { target: origin, source, audio } = await createSoundFixture(ctx, 'bookmix')
  const book = await importBook(ctx, origin.group, sixPagePdf(), 'draft.pdf')
  const handoff = handoffResultOf(
    await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
      method: 'POST',
      body: {
        sourceKind: 'book-draft',
        sourceId: 'book-parity',
        sourceTitle: book.title,
        bookId: book.id,
        sourceVersion: 1,
        sourceAsset: { assetId: source.assetId, versionId: source.versionId },
        width: 320,
        height: 180,
        fps: 30,
        frameCount: 60,
        subtitles: [],
      },
    }),
    201,
  )
  const target = targetEditorOf(origin.group, handoff)
  return { env, ctx, origin, target, audio }
}
type Setup = Awaited<ReturnType<typeof setup>>
function operations(fixture: Setup) {
  const { target } = fixture
  const save = async (expectedRevision: number, mutedShots: number[], project = target) =>
    soundStateOf(
      await saveSoundRevision(fixture.ctx, project, {
        editorRevision: 0,
        profile: 'natural',
        expectedRevision,
        mutedShots,
      }),
      201,
    )
  const mix = async (rev: number) =>
    hash(await independentOutputCheck(soundExportOf(await exportSoundRevision(fixture.ctx, target, rev))))
  const deliver = async (project = target) =>
    exportOf(
      await requestEditor(fixture.ctx, project.group, project.project.id, '/exports', {
        method: 'POST',
        body: {},
      }),
      201,
    )
  async function track(view: ExportView) {
    const res = await downloadExportItem(fixture.ctx, target.group, {
      projectId: view.projectId,
      exportId: view.id,
      itemId: itemOf(view, 'video').id,
    })
    assert.equal(res.status, 200)
    return hash(independentDecodeAudio(res.bytes))
  }
  return { save, mix, deliver, track }
}
async function replay(fixture: Setup) {
  const { target, origin, env } = fixture
  const { save, mix, deliver, track } = operations(fixture)
  const initial = await track(await deliver(origin))
  await save(0, [0], origin)
  assert.equal(await track(await deliver(origin)), initial)
  await save(0, [0])
  const first = await deliver()
  const expected = await mix(1)
  assert.equal(await track(first), expected)
  env.platform.failNext('writeComplete')
  const failed = await deliver()
  const video = itemOf(failed, 'video')
  assert.equal(video.status, 'failed')
  await save(1, [])
  await env.restart()
  fixture.ctx = soundContextOf(env)
  const ctx = fixture.ctx
  const second = await mix(2)
  assert.notEqual(second, expected)
  assert.equal(await track(await deliver()), second)
  const retry = await requestEditor(
    ctx,
    target.group,
    target.project.id,
    `/exports/${failed.id}/items/${video.id}/retry`,
    { method: 'POST', body: {} },
  )
  assert.equal(retry.status, 200)
  assert.equal(await track(failed), expected)
  assert.equal(await track(first), expected)
  return { first, expected, second }
}
async function edit(fixture: Setup, second: string) {
  const { target, ctx, audio, env } = fixture
  const { deliver, track } = operations(fixture)
  const image = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'book.png',
    contentType: 'image/png',
    bytes: (await deliveryMedia()).sourceImage,
    name: '图书换画',
    category: 'image',
    purpose: 'reference',
  })
  const change = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [replacementOf(image, 0, 30)],
    subtitles: [],
  })
  assert.equal(change.status, 201)
  const path = assetsPath(target.group, target.project.id) + '/' + audio.assetId + '/references'
  const cookie = target.group.account.cookie
  const ref = referenceOf(await ctx.client.request(path, { method: 'POST', cookie, body: {} }), 201)
  const external = {
    actionId: 'music',
    assetId: audio.assetId,
    versionId: audio.versionId,
    license: 'CC0-1.0',
    author: 'QA',
    source: '合成',
  }
  const updated = await saveSoundRevision(ctx, target, {
    expectedRevision: 2,
    editorRevision: 1,
    profile: 'soft',
    externalSounds: [external],
  })
  assert.equal(updated.status, 201)
  const edited = await deliver()
  const mixed = soundExportOf(await exportSoundRevision(ctx, target, 3))
  assert.equal(await track(edited), hash(await independentOutputCheck(mixed)))
  assert.notEqual(itemOf(edited, 'video').sha256, mixed.outputSha256)
  env.platform.failNext('writeComplete')
  const blocked = await deliver()
  const pending = itemOf(blocked, 'video')
  assert.equal(pending.status, 'failed')
  const historical = exportOf(
    await requestEditor(ctx, target.group, target.project.id, '/exports', {
      method: 'POST',
      body: { revision: 0 },
    }),
    201,
  )
  assert.equal(await track(historical), second)
  assert.equal((await ctx.client.request(path + '/' + ref.id, { method: 'DELETE', cookie })).status, 200)
  return { edited, mixed, blocked, pending }
}
test('CY-014/016 图书工程导出按声音修订冻结，重启和单项重试不换轨，普通工程保留原音', async (t) => {
  const fixture = await setup(t)
  const { first, expected, second } = await replay(fixture)
  const { edited, mixed, blocked, pending } = await edit(fixture, second)
  const { ctx, target, origin } = fixture
  const { track } = operations(fixture)
  const revoked = await downloadExportItem(ctx, target.group, {
    projectId: edited.projectId,
    exportId: edited.id,
    itemId: itemOf(edited, 'video').id,
  })
  assert.equal(revoked.status, 409)
  assert.equal(await track(first), expected)
  assert.equal((await exportSoundRevision(ctx, target, 3)).status, 404)
  assert.equal((await requestSound(ctx, target.group, target.project.id, '/exports/' + mixed.id)).status, 404)

  const read = (suffix: string, options = {}) =>
    requestSound(ctx, target.group, target.project.id, suffix, options)
  assert.equal((await read('/exports/' + mixed.id + '/verify', { method: 'POST', body: {} })).status, 404)
  assert.equal((await read('/revisions/3')).status, 404)
  const state = soundStateOf(await read(''))
  assert.ok(!state.exports.some((e) => e.id === mixed.id))
  const allowed = state.exports.find((e) => e.revision === 1)
  assert.ok(allowed)
  assert.equal((await read('/compare?left=' + allowed.id + '&right=' + mixed.id)).status, 404)
  assert.equal(
    (await requestSound(ctx, origin.group, origin.project.id, '/exports/' + allowed.id)).status,
    404,
  )

  const refused = await requestEditor(
    ctx,
    target.group,
    target.project.id,
    '/exports/' + blocked.id + '/items/' + pending.id + '/retry',
    { method: 'POST', body: {} },
  )
  assert.equal(refused.status, 409)
})
