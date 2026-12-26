import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { activeDraft, prepareDraft } from './support/book-studio-http-assert.mts'
import {
  importStudioBook,
  studioDetailOf,
  updateStudioDraft,
  snapshotStudio,
} from './support/book-studio-http-client.mts'

import { seedEntries } from './support/gallery-http-fixtures.mts'
import { createTemplate, createTask, updateTemplate, retireTemplate } from './support/gallery-http-client.mts'
test('图书读取冻结模板和任务行，换版不改旧选择，退役不可复用', async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const g = await createSyntheticGroup(ctx, 'bookgallery', 'cy')
  const { id: projectId } = await createNamedProject(ctx, g, '模板任务')
  await seedEntries(ctx, g)
  const tpl = await createTemplate(ctx, g, { name: '原版', entryId: 'OPUS-001' })
  const templateId = tpl.templateId
  const task = await createTask(ctx, g, projectId, {
    title: '任务',
    templateId,
    templateVersion: 1,
    items: [
      { itemKey: 'one', label: '第一行', binding: { kind: 'gallery-style', entryId: 'LOCAL-PET-HOOK' } },
    ],
  })
  const book = await importStudioBook(ctx, g, studioPdf())
  const draft = await prepareDraft(ctx, g, book)
  const patch = (revision: number, gallery: unknown) =>
    updateStudioDraft(ctx, g, book.id, draft.id, { revision, gallery })
  const gallery = { projectId, selection: { kind: 'task', taskId: task.taskId, itemKey: 'one' }, files: [] }
  const res = await patch(0, gallery)
  assert.equal(res.status, 200, res.text)
  assert.equal(
    (await updateTemplate(ctx, g, templateId, { expectedVersion: 1, entryId: 'LOCAL-PET-HOOK' })).status,
    200,
  )
  const saved = activeDraft(studioDetailOf(await snapshotStudio(ctx, g, book.id)))
  assert.deepEqual(Reflect.get(saved, 'gallery'), gallery)
  assert.match(JSON.stringify(saved), new RegExp(tpl.snapshotHash))
  assert.match(JSON.stringify(saved), /LOCAL-PET-HOOK/u)
  assert.equal(
    (await patch(1, { ...gallery, selection: { kind: 'template', templateId, version: 1 } })).status,
    200,
  )
  assert.equal((await retireTemplate(ctx, g, templateId, 2)).status, 200)
  assert.equal((await patch(2, gallery)).status, 400)
  assert.equal((await patch(2, null)).status, 200)
})

import { layoutGateway } from './support/book-studio-reference-gateway.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import { editValidDraft, uploadAudioStep, lockStep } from './support/book-studio-http-step-setup.mts'
import {
  approveStudioDraft,
  generateStudioLayouts,
  finalizeStudioDraft,
} from './support/book-studio-http-client.mts'
import { ffmpeg } from './support/book-studio-reference-film.mts'
async function assets(
  ctx: Parameters<typeof uploadNewAsset>[0],
  g: Parameters<typeof uploadNewAsset>[1],
  project: Parameters<typeof uploadNewAsset>[2],
) {
  const poster = ffmpeg(['-f', 'lavfi', '-i', 'color=green:size=420x240', '-frames:v', '1', '-f', 'mjpeg'])
  const files = []
  for (const input of [
    { kind: 'poster', fileName: 'cover.jpg', category: 'image', bytes: poster, contentType: 'image/jpeg' },
    {
      kind: 'guide',
      fileName: 'guide.txt',
      category: 'document',
      bytes: Buffer.from('合成书页说明'),
      contentType: 'text/plain',
    },
  ]) {
    const u = await uploadNewAsset(ctx, g, project, { ...input, name: input.fileName, purpose: 'source' })
    files.push({ entryId: 'OPUS-001', kind: input.kind, assetId: u.asset.id, versionId: u.version.versionId })
  }
  return files
}
test('图书生成从项目取回文本与 JPEG，模板换版后撤销审批，失效附件阻断生成', async (t) => {
  const { h, ctx, g, project, templateId, book, id, locked } = await setupRender(t)
  const files = await assets(ctx, g, project)
  const patch = (revision: number, version: number) =>
    updateStudioDraft(ctx, g, book.id, id, {
      revision,
      gallery: {
        projectId: project.id,
        selection: { kind: 'template', templateId, version },
        files: version === 1 ? files : files.map((f) => ({ ...f, entryId: 'LOCAL-PET-HOOK' })),
      },
    })
  const saved = activeDraft(studioDetailOf(await patch(locked.revision, 1)))
  const generate = () => generateStudioLayouts(ctx, g, book.id, id)
  const result = await generate()
  assert.equal(result.status, 200, result.text.slice(0, 200))
  const layout = activeDraft(studioDetailOf(result))
  assert.deepEqual(
    layout.scenes.map((s) => s.motion),
    ['page-turn', 'step-route'],
  )
  const sent = JSON.stringify(h.submissions.find((s) => s.purpose === 'book.layout')?.input)
  assert.match(sent, /合成书页说明/u)
  assert.doesNotMatch(sent, /image_url|data:image/u)
  const poster = h.platform.version(files[0]!.versionId)!
  assert.ok(
    sent.includes(
      JSON.stringify({
        type: 'image_asset',
        sample: { assetVersionId: poster.versionId, digest: poster.sha256, mediaType: 'image/jpeg' },
      }),
    ),
  )
  const approved = activeDraft(
    studioDetailOf(await approveStudioDraft(ctx, g, book.id, id, { revision: saved.revision, option: 1 })),
  )
  assert.ok(approved.approved)
  assert.equal(
    (await updateTemplate(ctx, g, templateId, { expectedVersion: 1, entryId: 'LOCAL-PET-HOOK' })).status,
    200,
  )
  const { finalizeStep } = await import('./support/book-studio-http-step-finalize.mts')
  const { firstExport } = await finalizeStep(ctx, g, book.id, id, { layoutDraft: layout, harness: h })
  assert.match(JSON.stringify(firstExport), /OPUS-001/u)
  const next = activeDraft(studioDetailOf(await patch(approved.revision, 2)))
  assert.equal(next.exports[0]?.sha256, firstExport.sha256)
  assert.match(JSON.stringify(next.exports[0]), /OPUS-001/u)
  assert.equal(next.approved, null)
  assert.deepEqual(next.audio, locked.audio)
  assert.deepEqual(next.locked?.captions, locked.locked?.captions)
  assert.equal((await finalizeStudioDraft(ctx, g, book.id, id)).status, 409)
  assert.ok(h.platform.markPendingDelete(files[1]!.versionId))
  const denied = await generate()
  assert.equal(denied.status, 400)
  assert.match(denied.text, /素材已失效/u)
})

import { authorized, clipBody } from './support/gallery-http-fixtures.mts'
import { createClip, clipAction } from './support/gallery-http-client.mts'
import { syntheticVideo } from './support/preview-http-flow.mts'
test('历史关联必须显式绑定自有视频，删除、版本伪造或图鉴无样片权限时拒绝', async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const g = await createSyntheticGroup(ctx, 'galleryhistory', 'cy')
  const project = await createNamedProject(ctx, g, '历史项目')
  const projectId = project.id
  await seedEntries(ctx, g)
  const clip = await createClip(
    ctx,
    g,
    projectId,
    clipBody({ title: '旧片', version: 3, authorization: authorized('LIC-HISTORY') }),
  )
  const book = await importStudioBook(ctx, g, studioPdf())
  const { id } = book
  const draft = await prepareDraft(ctx, g, book)
  const u = await uploadNewAsset(ctx, g, project, {
    fileName: 'film.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo(8, 72),
    category: 'video',
    purpose: 'source',
    name: '合成',
  })
  const ref = { projectId, assetId: u.asset.id, versionId: u.version.versionId }
  const history = { kind: 'history', version: 3, clipId: clip.clipId }
  const patch = (revision: number, selection: unknown, referenceVideo: unknown = ref) =>
    updateStudioDraft(ctx, g, id, draft.id, {
      revision,
      gallery: { projectId, selection, files: [] },
      referenceVideo,
    })
  assert.equal((await patch(0, history, null)).status, 400)
  assert.equal((await patch(0, { ...history, version: 4 })).status, 400)
  assert.equal((await patch(0, { kind: 'reference', entryId: 'LOCAL-PET-HOOK' })).status, 400)
  assert.equal((await patch(0, history)).status, 200)
  assert.equal((await clipAction(ctx, g, projectId, clip.clipId, 'delete')).status, 200)
  assert.equal((await patch(1, history)).status, 400)
  assert.equal((await patch(1, { kind: 'reference', entryId: 'OPUS-001' })).status, 200)
})
async function setupRender(t: import('node:test').TestContext) {
  const { startMp003Simulator } = await import('./support/mp-003-simulator.mts')
  const media = await startMp003Simulator({ allowLoopbackHttpGrants: true, frameOutputMode: 'write-grant' })
  t.after(() => media.close())
  const proxy = await layoutGateway(media.url)
  t.after(() => proxy.close())
  const h = await startBookStudioApiHarness({ apiEnv: { TC_PLATFORM_BASE_URL: proxy.url } })
  proxy.connect(h.gateway.url)
  t.after(() => h.stop())
  const { ctx } = h
  const g = await createSyntheticGroup(ctx, 'galleryrender', 'cy')
  seedLProfile(h.simulator, g.namespace, {
    purpose: 'book.layout',
    profileKey: 'book-selected',
    modelId: 'synthetic-layout',
    provider: 'bailian',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  const configVersion = h.simulator.publish(g.namespace, 'book-selected', {})
  const { modelsPath } = await import('./support/mp-005-harness.mts')
  const saved = await ctx.client.request(modelsPath({ group: g }, '/selections/book.layout'), {
    method: 'PUT',
    cookie: g.account.cookie,
    body: { profileKey: 'book-selected', defaultParameters: {} },
  })
  assert.equal(saved.status, 200, saved.text)
  const project = await createNamedProject(ctx, g, '排版')
  await seedEntries(ctx, g)
  const { templateId } = await createTemplate(ctx, g, { name: '测试方案', entryId: 'OPUS-001' })
  const book = await importStudioBook(ctx, g, studioPdf())
  const { id } = await prepareDraft(ctx, g, book)
  await editValidDraft(ctx, g, book.id, id)
  const audio = await uploadAudioStep(ctx, g, book.id, id, h)
  const locked = await lockStep(ctx, g, book.id, id, audio)
  return { h, ctx, g, project, templateId, book, id, locked, media, proxy, configVersion }
}

test('受控媒体 HTTP 六帧经视觉网关两轮规划和模板融合进入同一排版', async (t) => {
  const { h, ctx, g, project, templateId, book, id, locked, media, configVersion } = await setupRender(t)
  const { referenceVideo, bytes } = await uploadReference({ ctx, g, project, media })
  const gallery = {
    projectId: project.id,
    selection: { kind: 'template', templateId, version: 1 },
    files: [],
  }
  const saved = await updateStudioDraft(ctx, g, book.id, id, {
    revision: locked.revision,
    referenceVideo,
    gallery,
  })
  assert.equal(saved.status, 200)
  const result = await generateStudioLayouts(ctx, g, book.id, id)
  assert.equal(result.status, 200, result.text.slice(0, 200))
  const points = [...media.executions.values()].map(({ request }) => {
    assert.ok('selection' in request && request.selection.strategy === 'timestamp')
    return request.selection.point.pts
  })
  assert.deepEqual(points, [0, 10, 20, 52, 62, 72])
  const draft = activeDraft(studioDetailOf(result))
  const calls = h.submissions.filter((s) => s.purpose === 'book.layout')
  assert.equal(calls.length, 3)
  assert.ok(calls.every((c) => c.profileKey === 'book-selected'))
  for (const call of calls) {
    const { context } = call as typeof call & { context: { actorId: string; namespace: string } }
    assert.deepEqual(call.expectedModel, { modelId: 'synthetic-layout', configVersion })
    assert.equal(context.actorId, g.account.userId)
    assert.equal(context.namespace, g.namespace)
  }
  if (process.env.BOOK_MP005_EVIDENCE)
    writeFileSync(process.env.BOOK_MP005_EVIDENCE, JSON.stringify(calls.map((c) => c.input.messages)))
  assert.equal(JSON.stringify(calls).includes('image_url'), false, 'MP-005 拒绝 image_url')
  assert.equal(JSON.stringify(calls).includes('data:image'), false)
  const digest = createHash('sha256').update(bytes).digest('hex')
  const parts = calls[0]!.input.messages[1]!.content as unknown as {
    type: string
    sample: { assetVersionId: string }
  }[]
  assert.equal(parts.length, 12)
  for (const part of parts.filter((_, i) => i % 2 === 1)) {
    const id = part.sample.assetVersionId
    assert.match(id, /^av_[A-Za-z0-9_-]+$/u)
    assert.deepEqual(part, {
      type: 'image_asset',
      sample: { assetVersionId: id, digest, mediaType: 'image/jpeg' },
    })
    const v = h.platform.version(id)
    assert.equal(v?.ownerNamespace, g.namespace)
    assert.equal(v?.sha256, digest)
    assert.equal(v?.status, 'ready')
  }
  assert.match(JSON.stringify(calls[2]!.input), /OPUS-001/u)
  assert.match(JSON.stringify(calls[2]!.input), /0, 0.4, 0.8, 2.08, 2.48, 2.88/u)
  assert.equal(draft.scenes[0]?.motion, 'page-turn')
  assert.equal(draft.layouts.length, 3)
})

import { uploadReference } from './support/book-studio-reference-film.mts'
test('受理丢失且查单中断后重启，六帧版本和幂等键不变，只受理一次', async (t) => {
  const { h, ctx, g, project, book, id, locked, media, proxy } = await setupRender(t)
  const { referenceVideo } = await uploadReference({ ctx, g, project, media })
  const saved = await updateStudioDraft(ctx, g, book.id, id, { revision: locked.revision, referenceVideo })
  assert.equal(saved.status, 200)
  proxy.dropReceipts(true)
  const interrupted = await generateStudioLayouts(ctx, g, book.id, id)
  assert.ok(interrupted.status >= 400)
  const calls = () => h.submissions.filter((s) => s.purpose === 'book.layout')
  assert.equal(calls().length, 1)
  proxy.dropReceipts(false)
  const resumed = await h.restart()
  const result = await generateStudioLayouts(resumed, g, book.id, id)
  assert.equal(result.status, 200, result.text.slice(0, 200))
  assert.equal(calls()[0]!.idempotencyKey, calls()[1]!.idempotencyKey)
  assert.deepEqual(calls()[0]!.input, calls()[1]!.input)
  assert.equal(media.executions.size, 6)
  const accepted = h.simulator.operations.filter((op) => op.modelId === 'synthetic-layout')
  assert.equal(new Set(accepted.map((op) => op.invocationId)).size, 2)
  const version = (
    calls()[0]!.input.messages[1]!.content as unknown as { sample: { assetVersionId: string } }[]
  )[1]!.sample.assetVersionId
  assert.ok(h.platform.markPendingDelete(version))
  const revoked = await generateStudioLayouts(resumed, g, book.id, id)
  assert.equal(revoked.status, 400)
  assert.match(revoked.text, /图片版本已失效/u)
  assert.equal(media.executions.size, 6)
  assert.equal(calls().length, 3)
})

test('图鉴样片六帧加两海报可保存，再增加一张须在提交前报错', async (t) => {
  const { h, ctx, g, project, book, id, locked, media } = await setupRender(t)
  const { referenceVideo } = await uploadReference({ ctx, g, project, media })
  const [poster] = await assets(ctx, g, project)
  const names = ['LOCAL-PET-HOOK', 'PAPER-A', 'PAPER-B']
  const { createEntry } = await import('./support/gallery-http-client.mts')
  const { entryBody } = await import('./support/gallery-http-fixtures.mts')
  for (const entryKey of names.slice(1))
    await createEntry(
      ctx,
      g,
      entryBody({
        entryKey,
        family: '纸',
        note: '合成条目',
        library: 'local',
        name: entryKey,
        coverSource: 'illustration',
        previewSource: null,
        authorization: authorized('LIC-' + entryKey),
      }),
    )
  const { assetId, versionId, projectId } = referenceVideo
  const patch = (n: number) =>
    updateStudioDraft(ctx, g, book.id, id, {
      revision: locked.revision,
      styleIds: ['OPUS-001', ...names],
      gallery: {
        projectId,
        selection: null,
        files: [
          { kind: 'preview', assetId, versionId, entryId: 'OPUS-001' },
          ...names.slice(0, n).map((entryId) => ({ ...poster, entryId })),
        ],
      },
    })
  const over = await patch(3)
  assert.equal(over.status, 400)
  assert.match(over.text, /8 张/u)
  assert.equal((await patch(2)).status, 200)
  assert.equal(h.submissions.filter((s) => s.purpose === 'book.layout').length, 0)
  const result = await generateStudioLayouts(ctx, g, book.id, id)
  assert.equal(result.status, 200, result.text.slice(0, 190))
  const calls = h.submissions.filter((s) => s.purpose === 'book.layout')
  assert.equal(calls.length, 1)
  const sent = JSON.stringify(calls[0]!.input)
  assert.equal(sent.split('image_asset').length, 9)
  assert.doesNotMatch(sent, /data:image|image_url/u)
  assert.match(sent, /OPUS-001 2.60s/u)
  if (process.env.BOOK_MP005_EVIDENCE)
    writeFileSync(
      process.env.BOOK_MP005_EVIDENCE + '.eight',
      JSON.stringify(calls.map((c) => c.input.messages)),
    )
})

test('CY-011 书页视觉接单前换版不产生调用或新排版', async (t) => {
  const { h, ctx, g, project, book, id, locked, media, proxy, configVersion } = await setupRender(t)
  const { referenceVideo } = await uploadReference({ ctx, g, project, media })
  const saved = await updateStudioDraft(ctx, g, book.id, id, { revision: locked.revision, referenceVideo })
  assert.equal(saved.status, 200)
  proxy.beforeInvocation(() => h.simulator.publish(g.namespace, 'book-selected', {}))
  const rejected = await generateStudioLayouts(ctx, g, book.id, id)
  assert.equal(h.simulator.operations.filter((op) => op.modelId === 'synthetic-layout').length, 0)
  assert.equal(rejected.status, 409)
  const [call] = h.submissions.filter((s) => s.purpose === 'book.layout')
  assert.deepEqual(call?.expectedModel, { modelId: 'synthetic-layout', configVersion })
  const draft = activeDraft(studioDetailOf(await snapshotStudio(ctx, g, book.id)))
  assert.equal(draft.layouts.length, 0)
})
