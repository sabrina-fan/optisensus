import { requestEditor } from './support/editor-http-flow.mts'
import { exportOf, itemOf, downloadExportItem } from './support/editor-delivery-fixtures.mts'
import { soundExportOf } from './support/sound-http-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, snapshotStudio } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  createDraftWithAudio,
  creationBookOf,
  creationResponseBody,
} from './support/book-studio-creation-http-support.mts'
import { requestSound, soundStateOf } from './support/sound-http-flow.mts'

test('图书自动交接后混音读取真实成片分镜，重启不按秒重排', { timeout: 150000 }, async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'bookmixauto', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const submitted = await batchCreation(ctx, group, book.id, {
    batchId: 'mix-scenes',
    items: [{ draftId: draft.id, mode: 'smart' }],
  })
  const batch = batchOf(creationResponseBody(submitted))
  const project = batch.items[0]?.enroll?.projectId
  assert.ok(project)
  const saved = creationBookOf(await snapshotStudio(ctx, group, book.id)).drafts.find(
    (d) => d.id === draft.id,
  )
  assert.ok(saved?.scenes.length)
  const bounds = saved.scenes.map((s) => [s.from, s.to])
  const next = await h.restart()
  const plan = soundStateOf(await requestSound(next, group, project, '')).plan
  assert.deepEqual(
    plan?.shots.map((s) => [s.fromFrame, s.toFrame]),
    bounds,
  )
  soundStateOf(
    await requestSound(next, group, project, '/revisions', {
      method: 'POST',
      body: {
        expectedRevision: 0,
        editorRevision: 0,
        profile: 'natural',
        mutedShots: [0],
        externalSounds: [],
      },
    }),
    201,
  )
  const mix = soundExportOf(
    await requestSound(next, group, project, '/revisions/1/exports', { method: 'POST', body: {} }),
  )
  const record = exportOf(
    await requestEditor(next, group, project, '/exports', { method: 'POST', body: {} }),
    201,
  )
  const video = itemOf(record, 'video')
  assert.equal(video.status, 'ready')
  const file = await downloadExportItem(next, group, {
    projectId: project,
    exportId: record.id,
    itemId: video.id,
  })
  assert.equal(file.status, 200)
  assert.equal(video.sha256, mix.outputSha256)
})
