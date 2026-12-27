import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import { syntheticVideo } from './support/preview-http-flow.mts'
import { type BookStudioApiHarness, startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { activeDraft, draftOf, prepareDraft } from './support/book-studio-http-assert.mts'
import {
  generateIdeas,
  importStudioBook,
  requestStudio,
  selectIdea,
  studioDetailOf,
  updateStudioDraft,
  snapshotStudio,
} from './support/book-studio-http-client.mts'

async function prepareVideoReference(harness: BookStudioApiHarness) {
  const { ctx } = harness
  const group = await createSyntheticGroup(ctx, 'bookref', 'cy')
  const project = await createNamedProject(ctx, group, '图书视频')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await prepareDraft(ctx, group, book)
  const video = {
    fileName: 'book.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo(8, 72),
    name: '参考片',
    category: 'video',
    purpose: 'source',
  }
  const uploaded = await uploadNewAsset(ctx, group, project, video)
  const ref = { projectId: project.id, assetId: uploaded.asset.id, versionId: uploaded.version.versionId }
  const register = (referenceVideo: unknown) =>
    requestStudio(ctx, group, book.id, {
      method: 'POST',
      suffix: '/references',
      body: { account: '合成视频账号', caption: '图书文案', referenceVideo },
    })
  return { ctx, group, project, book, draft, video, ref, register }
}

test('CY-011 仅绑定本项目当前视频版本，回读、拒绝失效输入和清除', async (t) => {
  const harness = await startBookStudioApiHarness()
  t.after(() => harness.stop())
  const { ctx, group, project, book, draft, video, ref, register } = await prepareVideoReference(harness)
  const registered = studioDetailOf(await register(ref))
  assert.ok('references' in registered && Array.isArray(registered.references))
  const [idea] = studioDetailOf(await generateIdeas(ctx, group, book.id)).ideas
  assert.ok(idea)
  const reference: unknown = registered.references[0]
  assert.ok(reference && typeof reference === 'object' && 'id' in reference)
  assert.deepEqual(idea.referenceIds, [reference.id])
  const select = () => selectIdea(ctx, group, book.id, idea.id)
  const patch = (revision: number, referenceVideo: unknown) =>
    updateStudioDraft(ctx, group, book.id, draft.id, { revision, referenceVideo })
  const saved = activeDraft(studioDetailOf(await patch(0, ref)))
  assert.deepEqual(saved.referenceVideo, ref)
  assert.deepEqual(activeDraft(studioDetailOf(await snapshotStudio(ctx, group, book.id))).referenceVideo, ref)
  const other = await createNamedProject(ctx, group, '另一项目')
  for (const invalid of [
    'https://example.test/v',
    '/etc/file',
    { ...ref, projectId: other.id },
    { ...ref, versionId: 'unknown' },
  ]) {
    assert.equal((await patch(saved.revision, invalid)).status, 400)
    assert.equal((await register(invalid)).status, 400)
  }
  assert.deepEqual(activeDraft(studioDetailOf(await select())).referenceVideo, ref)
  const next = await uploadNewAsset(ctx, group, project, {
    ...video,
    assetId: ref.assetId,
    bytes: syntheticVideo(9, 72),
  })
  assert.equal((await patch(saved.revision, ref)).status, 400)
  assert.equal((await register(ref)).status, 400)
  assert.equal((await select()).status, 400)
  assert.equal(studioDetailOf(await snapshotStudio(ctx, group, book.id)).drafts.length, 2)
  const unavailable = await uploadNewAsset(ctx, group, project, { ...video, bytes: syntheticVideo(3, 72) })
  assert.ok(harness.platform.markPendingDelete(unavailable.version.versionId))
  assert.equal(
    (
      await patch(saved.revision, {
        projectId: project.id,
        assetId: unavailable.asset.id,
        versionId: unavailable.version.versionId,
      })
    ).status,
    400,
  )
  assert.notEqual(next.version.versionId, ref.versionId)

  const current = { ...ref, versionId: next.version.versionId }
  const replaced = draftOf(studioDetailOf(await patch(saved.revision, current)), draft.id)
  assert.deepEqual(replaced.referenceVideo, current)
  assert.equal(draftOf(studioDetailOf(await patch(replaced.revision, null)), draft.id).referenceVideo, null)
  studioDetailOf(await register(current))
  assert.deepEqual(activeDraft(studioDetailOf(await select())).referenceVideo, current)
})

test('有审批的草稿更换图鉴风格后保留配音和锁定，未授权、过期、超限均不写入', async (t) => {
  const harness = await startBookStudioApiHarness()
  t.after(() => harness.stop())
  const { ctx } = harness
  const group = await createSyntheticGroup(ctx, 'bookstyles', 'cy')
  const { seedEntries } = await import('./support/gallery-http-fixtures.mts')
  await seedEntries(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const { id } = await prepareDraft(ctx, group, book)
  const { editValidDraft, uploadAudioStep, lockStep } =
    await import('./support/book-studio-http-step-setup.mts')
  const { generateLayoutsStep, approveStep } = await import('./support/book-studio-http-step-finalize.mts')
  await editValidDraft(ctx, group, book.id, id)
  const audio = await uploadAudioStep(ctx, group, book.id, id, harness)
  const locked = await lockStep(ctx, group, book.id, id, audio)
  const layouts = await generateLayoutsStep(ctx, group, book.id, id, harness)
  const approved = await approveStep(ctx, group, book.id, id, layouts)
  const change = (styleIds: string[]) =>
    updateStudioDraft(ctx, group, book.id, id, { revision: approved.revision, styleIds })
  for (const bad of [
    ['missing'],
    ['UNAUTHORIZED-001'],
    ['EXPIRED-001'],
    Array<string>(7).fill('LOCAL-PET-HOOK'),
  ]) {
    assert.equal((await change(bad)).status, 400)
  }
  const updated = activeDraft(studioDetailOf(await change(['LOCAL-PET-HOOK'])))
  assert.equal(updated.approved, null)
  assert.deepEqual(updated.layouts, [])
  assert.deepEqual(updated.locked, { ...locked.locked, revision: updated.revision })
  assert.deepEqual(updated.audio, locked.audio)
  assert.deepEqual(updated.styleIds, ['LOCAL-PET-HOOK'])
  assert.equal(updated.stage, 'layout')
  const { generateStudioLayouts } = await import('./support/book-studio-http-client.mts')
  const denied = await generateStudioLayouts(ctx, group, book.id, id)
  assert.equal((denied.body as { code: string }).code, 'BOOK_AI_FAILED')
  assert.deepEqual(
    activeDraft(studioDetailOf(await snapshotStudio(ctx, group, book.id))).locked,
    updated.locked,
  )
})

test('首次绑定也拒绝异空间素材、伪造本项目归属和已登记的图片，原稿保持不变', async (t) => {
  const harness = await startBookStudioApiHarness()
  t.after(() => harness.stop())
  const { ctx } = harness
  const local = await createSyntheticGroup(ctx, 'refowner', 'cy')
  const foreign = await createSyntheticGroup(ctx, 'refoutside', 'cy')
  const here = await createNamedProject(ctx, local, '图书项目')
  const there = await createNamedProject(ctx, foreign, '外部项目')
  const book = await importStudioBook(ctx, local, studioPdf())
  const draft = await prepareDraft(ctx, local, book)
  const uploaded = await uploadNewAsset(ctx, foreign, there, {
    fileName: 'other.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo(5, 72),
    name: '其他空间',
    category: 'video',
    purpose: 'source',
  })
  const { syntheticPng } = await import('./support/assets-http-flow.mts')
  const image = await uploadNewAsset(ctx, local, here, {
    fileName: 'cover.png',
    bytes: syntheticPng(4),
    name: '图书封面',
    category: 'image',
    purpose: 'source',
  })
  const target = { assetId: uploaded.asset.id, versionId: uploaded.version.versionId }
  for (const referenceVideo of [
    { ...target, projectId: there.id },
    { ...target, projectId: here.id },
    { assetId: image.asset.id, versionId: image.version.versionId, projectId: here.id },
  ]) {
    const registration = await requestStudio(ctx, local, book.id, {
      method: 'POST',
      suffix: '/references',
      body: { account: '合成账号', caption: '不应登记', referenceVideo },
    })
    assert.equal(registration.status, 400)
    const response = await updateStudioDraft(ctx, local, book.id, draft.id, {
      revision: draft.revision,
      referenceVideo,
    })
    assert.equal(response.status, 400)
    assert.equal((response.body as { code: string }).code, 'INVALID_BOOK_INPUT')
  }
  const fresh = activeDraft(studioDetailOf(await snapshotStudio(ctx, local, book.id)))
  assert.equal(fresh.revision, draft.revision)
  assert.equal(fresh.referenceVideo, null)
})
