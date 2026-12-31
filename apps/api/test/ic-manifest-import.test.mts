import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { startCanvasApiHarness } from './support/canvas-http-setup.mts'
import {
  acceptInvitation,
  inviteMember,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
} from './support/permissions-http-flow.mts'
import { canvasArchive } from './support/canvas-archive-fixture.mts'
import { importArchive, exportArchive } from './support/canvas-archive-http.mts'
import {
  canvasesPath,
  createCanvas,
  exportCanvasPackage,
  listCanvases,
  openCanvas,
  renameCanvas,
  deleteCanvas,
  importCanvasPackage,
} from './support/canvas-http-client.mts'

async function setupManifest(t: TestContext) {
  const harness = await startCanvasApiHarness({ withPlatform: true })
  t.after(() => harness.stop())
  const { ctx, platform } = harness
  assert.ok(platform)
  const account = await createActiveAccount(ctx, 'manifest@example.test', '导演')
  const workspaceId = await createWorkspace(ctx, '合成场景', account.email)
  const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
  const group = { account, workspaceId, namespace, workbench: 'ic' as const }
  const [source] = (await importArchive(ctx, group, canvasArchive())).canvases
  assert.ok(source)
  const second = await createCanvas(ctx, group, { name: '不选' })
  const exported = await exportCanvasPackage(ctx, group, { projectIds: [source.id, second.id] })
  const entry = exported.projects[0]!
  const selected = { ...exported, projects: [entry] }
  const requestId = crypto.randomUUID()
  const send = (data: unknown = selected, cookie = account.cookie, key: string = requestId) =>
    ctx.client.request(canvasesPath(group) + '/import', {
      method: 'POST',
      cookie,
      body: { package: data, requestId: key },
    })
  const uploads = () => platform.requests.filter((r) => r.pathname.includes('/uploads')).length
  const before = uploads()
  const versions = [
    ...new Set(
      platform.requests.flatMap((r) => {
        const id = /\/v1\/storage\/assets\/([^/]+)\/holds$/u.exec(r.pathname)?.[1]
        return id ? [id] : []
      }),
    ),
  ]
  assert.equal(versions.length, 4)
  const counts = () => versions.map((id) => platform.activeHolds(id).length)
  const initial = counts()
  return {
    ctx,
    platform,
    account,
    workspaceId,
    group,
    source,
    second,
    entry,
    selected,
    send,
    uploads,
    before,
    counts,
    initial,
  }
}

async function checkRejections({
  platform,
  send,
  counts,
  initial,
  ctx,
  account,
  workspaceId,
  selected,
  entry,
  second,
  group,
}: Awaited<ReturnType<typeof setupManifest>>) {
  platform.failNext('hold', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const failed = await send()
  assert.equal(failed.status, 503, failed.text)
  assert.deepEqual(counts(), initial)
  const viewer = await createActiveAccount(ctx, 'manifest-viewer@example.test', '只读')
  await acceptInvitation(
    ctx,
    viewer.cookie,
    await inviteMember(ctx, account.cookie, workspaceId, viewer.email, 'viewer'),
  )
  assert.equal((await send(selected, viewer.cookie)).status, 403)
  for (const invalid of [
    { ...selected, version: 2 },
    { ...selected, projects: [{ ...entry, files: [] }] },
    {
      ...selected,
      projects: [{ ...entry, files: entry.files.map((f) => ({ ...f, sha256: 'a'.repeat(64) })) }],
    },
    { ...selected, projects: [{ ...entry, project: { ...entry.project, id: second.id } }] },
  ]) {
    const rejected = await send(invalid)
    assert.equal(rejected.status, 400, rejected.text)
  }
  assert.equal((await listCanvases(ctx, group)).length, 2)
}

test('IC-MANIFEST-IMPORT 选中一张，固定源版本、拒绝伪造、失败回收和并发重放', async (t) => {
  const state = await setupManifest(t)
  await checkRejections(state)
  const { ctx, platform, account, group, source, entry, selected, send, uploads, before, counts, initial } =
    state
  const [first, replay] = await Promise.all([send(), send()])
  assert.equal(first.status, 201, first.text)
  assert.deepEqual(first.body, replay.body)
  assert.deepEqual((await send()).body, first.body)
  const changed = { ...entry, project: { ...entry.project, title: '改名冲突' } }
  assert.equal((await send({ ...selected, projects: [changed] })).status, 412)
  assert.deepEqual(
    counts(),
    initial.map((n) => n + 1),
  )
  const copy = (first.body as { canvases: { id: string }[] }).canvases[0]!
  assert.notEqual(copy.id, source.id)
  assert.deepEqual((await openCanvas(ctx, group, copy.id)).document, source.document)
  assert.deepEqual(await openCanvas(ctx, group, source.id), source)
  assert.equal((await listCanvases(ctx, group)).length, 3)
  assert.equal(uploads(), before)
  assert.equal((await exportArchive(ctx, group, copy.id)).status, 200)
  const [unbound] = await importCanvasPackage(ctx, group, { package: selected })
  const fake = { ...entry, project: { ...entry.project, id: unbound!.id } }
  const rejected = await send({ ...selected, projects: [fake] }, account.cookie, crypto.randomUUID())
  assert.equal(rejected.status, 400, rejected.text)
  assert.match(rejected.text, /缺少授权/u)
  const pause = platform.pauseNextHold()
  const stale = send(selected, account.cookie, crypto.randomUUID())
  await pause.started
  try {
    await renameCanvas(ctx, group, { canvasId: source.id, expectedVersion: 1, name: '更新后的源' })
  } finally {
    pause.release()
  }
  assert.equal((await stale).status, 400)
  assert.deepEqual(
    counts(),
    initial.map((n) => n + 1),
  )
  assert.equal((await listCanvases(ctx, group)).length, 4)
  await deleteCanvas(ctx, group, { canvasId: source.id, expectedVersion: 2 })
  assert.deepEqual((await send()).body, first.body)
  assert.equal((await exportArchive(ctx, group, copy.id)).status, 200)
})

import { createImageEntry, nodeChange } from './support/personal-assets-http-canvas-integrity-fixtures.mts'
import {
  canvasNode,
  saveDocument,
  savedCanvas,
  bindingOf,
  previewMedia,
} from './support/personal-assets-http-canvas-shared.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'

test('IC-MANIFEST-IMPORT 显式引用固定版本，拒绝伪造，换持有后删除原件仍能预览', async (t) => {
  const harness = await startCanvasApiHarness({ withPlatform: true })
  t.after(() => harness.stop())
  const { ctx, platform } = harness
  assert.ok(platform)
  const group = { ...(await createSyntheticGroup(ctx, 'manifest-photo', 'ic')), workbench: 'ic' as const }
  const image = await createImageEntry(ctx, group, 75)
  const original = await createCanvas(ctx, group, { name: '站台' })
  const photo = canvasNode('image', '街景', 100)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      ...nodeChange(group, original, [photo]),
      imports: [{ nodeId: photo.id, entryId: image.id, requestId: crypto.randomUUID() }],
    }),
  )
  const ref = bindingOf(saved.document.nodes[0]!)
  const data = await exportCanvasPackage(ctx, group, { projectIds: [original.id] })
  const requestId = crypto.randomUUID()
  const send = (value: unknown) =>
    ctx.client.request(canvasesPath(group) + '/import', {
      cookie: group.account.cookie,
      method: 'POST',
      body: { package: value, requestId },
    })
  const forged = structuredClone(data)
  const node = forged.projects[0]!.project.nodes[0]!
  node.metadata.assetReference = { ...ref, versionId: 'wrong' }
  const invalid = await send(forged)
  assert.equal(invalid.status, 400, invalid.text)
  const imported = await send(data)
  assert.equal(imported.status, 201, imported.text)
  assert.deepEqual((await send(data)).body, imported.body)
  const id = (imported.body as { canvases: { id: string }[] }).canvases[0]!.id
  const copy = await openCanvas(ctx, group, id)
  const binding = bindingOf(copy.document.nodes[0]!)
  assert.equal(binding.versionId, ref.versionId)
  assert.notEqual(binding.referenceId, ref.referenceId)
  await deleteCanvas(ctx, group, { canvasId: original.id, expectedVersion: saved.version })
  assert.equal((await previewMedia(ctx, group, copy, photo.id)).status, 200)
})
