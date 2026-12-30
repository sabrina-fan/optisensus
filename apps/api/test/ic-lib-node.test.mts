import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createActiveAccount, createWorkspace, grantEntitlement } from './support/permissions-http-flow.mts'
import { startCanvasApiHarness } from './support/canvas-http-setup.mts'
import { canvasesPath, createCanvas } from './support/canvas-http-client.mts'
import { canvasFixtureDocument } from './support/canvas-http-fixture.mts'

import { createHash } from 'node:crypto'
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOo7DAGAAKyATVXZYznAAAAAElFTkSuQmCC'

async function setup(t: TestContext, label: string) {
  const harness = await startCanvasApiHarness({ withPlatform: true })
  t.after(() => harness.stop())
  const { ctx, platform } = harness
  assert.ok(platform)
  const account = await createActiveAccount(ctx, label + '@example.test', '合成摄影师')
  const workspaceId = await createWorkspace(ctx, '合成短片', account.email)
  const { cookie } = account
  const namespace = await grantEntitlement(ctx, cookie, workspaceId, 'ic')
  const group = { account, workspaceId, namespace, workbench: 'ic' as const }
  return { ctx, platform, workspaceId, cookie, group }
}

test('IC-LIB-NODE 只接受服务器快照，同一请求并发只存一份', async (t) => {
  const { ctx, group, cookie } = await setup(t, 'library')
  const document = canvasFixtureDocument()
  const canvas = await createCanvas(ctx, group, { name: '湖边', document })
  const base = canvasesPath(group).replace(/canvases$/u, '')
  const save = (extra: Record<string, unknown> = {}, id = 'text-1') =>
    ctx.client.request(base + 'canvas-library/' + canvas.id + '/nodes/' + id, {
      cookie,
      method: 'POST',
      body: { requestId: 'same', expectedVersion: 1, ...extra },
    })
  const [first, replay] = await Promise.all([save(), save()])
  assert.equal(first.status, 201, first.text)
  assert.deepEqual(first.body, replay.body)
  assert.equal((await save({ content: '替换正文' })).status, 400)
  assert.equal((await save({ expectedVersion: 2 })).status, 412)
  assert.equal((await save({}, 'video-1')).status, 404)
  const listed = await ctx.client.request(base + 'personal-assets', { cookie })
  const { entries } = listed.body as { entries: { content: string }[] }
  assert.equal(entries.length, 1)
  assert.equal(entries[0]?.content, document.nodes.find((n) => n.id === 'text-1')?.metadata.content)
})

import { acceptInvitation, inviteMember } from './support/permissions-http-flow.mts'
import { importArchive } from './support/canvas-archive-http.mts'
import { canvasArchive } from './support/canvas-archive-fixture.mts'
import { openCanvas } from './support/canvas-http-client.mts'

async function archiveCopy(t: TestContext) {
  const { ctx, platform, group, workspaceId, cookie } = await setup(t, 'author')
  const [canvas] = (await importArchive(ctx, group, canvasArchive())).canvases
  assert.ok(canvas)
  const base = canvasesPath(group).replace(/canvases$/u, '')
  const save = (nodeId: string, actor = cookie, requestId = nodeId) =>
    ctx.client.request(base + 'canvas-library/' + canvas.id + '/nodes/' + nodeId, {
      cookie: actor,
      method: 'POST',
      body: { requestId, expectedVersion: 1 },
    })
  for (const role of ['viewer', 'member']) {
    const other = await createActiveAccount(ctx, role + '@example.test', role)
    await acceptInvitation(ctx, other.cookie, await inviteMember(ctx, cookie, workspaceId, other.email, role))
    await openCanvas(ctx, { ...group, account: other }, canvas.id)
    const rejected = await save('video-1', other.cookie)
    assert.equal(rejected.status, 403, rejected.text)
  }
  const target = await createCanvas(ctx, group, { name: '复用' })
  const imports = []
  const nodes = []
  const versions = []
  const uploads = () => platform.requests.filter((req) => req.pathname.includes('/uploads')).length
  const before = uploads()
  for (const id of ['video-1', 'audio-1']) {
    const node: CanvasNode | undefined = canvas.document.nodes.find((n) => n.id === id)
    assert.ok(node)
    platform.failNext('hold')
    const failed = await save(id)
    assert.equal(failed.status, 502, failed.text)
    const [saved, repeated] = await Promise.all([save(id), save(id)])
    assert.equal(saved.status, 201, saved.text)
    assert.deepEqual(saved.body, repeated.body)
    const { entryId, version } = saved.body as { entryId: string; version: string }
    assert.equal(platform.version(version)?.contentType, node.metadata.mimeType)
    assert.deepEqual(
      platform.activeHolds(version).filter((h) => h.startsWith('personal-entry:')),
      ['personal-entry:' + entryId],
    )
    versions.push(version)
    imports.push({ entryId, nodeId: id, requestId: crypto.randomUUID() })
    nodes.push({ ...node, metadata: {} })
  }
  const copy = await ctx.client.request(canvasesPath(group) + '/' + target.id + '/document', {
    method: 'PUT',
    cookie,
    body: { expectedVersion: 1, document: { ...target.document, nodes }, imports },
  })
  assert.equal(copy.status, 200, copy.text)
  assert.equal(uploads(), before)
  return { ctx, platform, group, canvas, target, versions, cookie, save }
}

test('IC-LIB-NODE 本人导入、失败回收、跨画布固定版本和原件删除', async (t) => {
  const { ctx, platform, group, canvas, target, versions, cookie, save } = await archiveCopy(t)
  const original = canvasesPath(group) + '/' + canvas.id
  const pause = platform.pauseNextHold()
  const stale = save('audio-2')
  await pause.started
  try {
    const deleted = await ctx.client.request(original, {
      method: 'DELETE',
      cookie,
      body: { expectedVersion: 1 },
    })
    assert.equal(deleted.status, 200, deleted.text)
  } finally {
    pause.release()
  }
  assert.equal((await stale).status, 412)
  const reopened = await openCanvas(ctx, group, target.id)
  assert.deepEqual(
    reopened.document.nodes.map((n) => (n.metadata.assetReference as { versionId: string }).versionId),
    versions,
  )
  for (const version of versions) {
    assert.ok(platform.activeHolds(version).some((h) => h.startsWith('canvas-personal:' + target.id + ':')))
    assert.ok(platform.activeHolds(version).some((h) => h.startsWith('personal-entry:')))
  }
})

import { createImageEntry, nodeChange } from './support/personal-assets-http-canvas-integrity-fixtures.mts'
import {
  canvasNode,
  saveDocument,
  savedCanvas,
  bindingOf,
  previewMedia,
} from './support/personal-assets-http-canvas-shared.mts'

test('IC-LIB-NODE 旧图片导入回执与固定版本，事务失败不留引用，删除来源节点仍可预览', async (t) => {
  const { ctx, platform, group, cookie } = await setup(t, 'photo')
  const image = await createImageEntry(ctx, group, 75)
  const source = await createCanvas(ctx, group, { name: '图片来源' })
  const photo = canvasNode('image', '街景', 100)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      ...nodeChange(group, source, [photo]),
      imports: [{ nodeId: photo.id, entryId: image.id, requestId: crypto.randomUUID() }],
    }),
  )
  const original = bindingOf(saved.document.nodes[0]!)
  const save = () =>
    ctx.client.request(
      canvasesPath(group).replace(/canvases$/u, 'canvas-library/') + source.id + '/nodes/' + photo.id,
      { cookie, method: 'POST', body: { expectedVersion: saved.version, requestId: 'photo' } },
    )
  const response = await save()
  assert.equal(response.status, 201, response.text)
  const { entryId, version } = response.body as { entryId: string; version: string }
  assert.equal(version, original.versionId)
  const before = platform.activeHolds(version).sort()
  const target = await createCanvas(ctx, group, { name: '独立副本' })
  const insert = () =>
    saveDocument(ctx, {
      ...nodeChange(group, target, [photo]),
      imports: [{ nodeId: photo.id, entryId, requestId: crypto.randomUUID() }],
    })
  platform.failNext('hold')
  const failed = await insert()
  assert.equal(failed.status, 502, failed.text)
  assert.deepEqual(await openCanvas(ctx, group, target.id), target)
  assert.deepEqual(platform.activeHolds(version).sort(), before)
  const copied = savedCanvas(await insert())
  const binding = bindingOf(copied.document.nodes[0]!)
  assert.equal(binding.versionId, version)
  assert.notEqual(binding.referenceId, original.referenceId)
  savedCanvas(await saveDocument(ctx, nodeChange(group, saved, [])))
  const reopened = await openCanvas(ctx, group, target.id)
  assert.equal((await previewMedia(ctx, group, reopened, photo.id)).status, 200)
})

import type { CanvasNode } from '../src/canvas/index.ts'

import { revokeEntitlement } from './support/permissions-http-flow.mts'

test('IC-LIB-NODE 拖入先持久化，上传失败、版本竞争和撤权均无残留', async (t) => {
  const { ctx, platform, group, workspaceId, cookie } = await setup(t, 'inline')
  const node = {
    ...canvasNode('image', '新图', 110),
    metadata: {
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,' + pixel,
    },
  }
  const source = await createCanvas(ctx, group, { name: '新画布' })
  const add = () => saveDocument(ctx, nodeChange(group, source, [node]))
  platform.failNext('upload')
  const failed = await add()
  assert.equal(failed.status, 502, failed.text)
  assert.deepEqual(await openCanvas(ctx, group, source.id), source)
  const persisted = savedCanvas(await add())
  const version = bindingOf(persisted.document.nodes[0]!).versionId
  assert.equal(persisted.document.nodes[0]?.metadata.dataUrl, undefined)
  const count = () => platform.requests.filter((req) => req.pathname.includes('/uploads')).length
  const before = count()
  const resaved = savedCanvas(await saveDocument(ctx, nodeChange(group, persisted, persisted.document.nodes)))
  const save = (canvasId: string, expectedVersion: number) =>
    ctx.client.request(
      canvasesPath(group).replace(/canvases$/u, 'canvas-library/') + canvasId + '/nodes/' + node.id,
      { cookie, method: 'POST', body: { expectedVersion, requestId: 'inline' } },
    )
  const first = await save(source.id, resaved.version)
  assert.equal(first.status, 201, first.text)
  assert.equal((first.body as { version: string }).version, version)
  assert.deepEqual((await save(source.id, resaved.version)).body, first.body)
  assert.equal(count(), before)
  const old = await createCanvas(ctx, group, {
    name: '旧稿',
    document: { ...source.document, nodes: [node] },
  })
  const oldSave = savedCanvas(await saveDocument(ctx, nodeChange(group, old, [node])))
  assert.equal((await save(old.id, oldSave.version)).status, 403)
  assert.equal(count(), before)
  for (const reason of ['race', 'revoke']) {
    const canvas = await createCanvas(ctx, group, { name: reason })
    const gate = platform.pauseNextHold()
    const start = platform.holdEvents.length
    const pending = saveDocument(ctx, nodeChange(group, canvas, [node]))
    await Promise.race([gate.started, pending.then((r) => assert.fail(r.text))])
    try {
      if (reason === 'race') savedCanvas(await saveDocument(ctx, nodeChange(group, canvas, [])))
      else await revokeEntitlement(ctx, cookie, workspaceId, 'ic')
    } finally {
      gate.release()
    }
    const rejected = await pending
    assert.equal(rejected.status, reason === 'race' ? 412 : 403, rejected.text)
    const holds = platform.holdEvents.slice(start).filter((e) => e.action === 'acquire')
    assert.equal(holds.length, 1)
    for (const hold of holds) assert.equal(platform.isHeld(hold.versionId, hold.holderId), false)
  }
})

test('IC-LIB-NODE PNG 原回执仅创建者可用，重试沿用固定版本', async (t) => {
  const { ctx, group, cookie, workspaceId } = await setup(t, 'png')
  const source = await createCanvas(ctx, group, { name: '画布 PNG' })
  const rawBody = Buffer.from(pixel, 'base64')
  const sha = createHash('sha256').update(rawBody).digest('hex')
  const root = canvasesPath(group)
  const result = await ctx.client.request(
    root + '/' + source.id + '/media/png?expectedVersion=1&nodeId=photo&x=10&y=20&sha256=' + sha,
    { method: 'POST', cookie, rawBody, headers: { 'Content-Type': 'image/png' } },
  )
  const canvas = savedCanvas(result)
  const use = (actor: string) =>
    ctx.client.request(root.replace(/canvases$/u, 'canvas-library/') + source.id + '/nodes/photo', {
      cookie: actor,
      method: 'POST',
      body: { expectedVersion: canvas.version, requestId: 'png' },
    })
  const other = await createActiveAccount(ctx, 'other@example.test', '协作者')
  await acceptInvitation(
    ctx,
    other.cookie,
    await inviteMember(ctx, cookie, workspaceId, other.email, 'member'),
  )
  assert.equal((await use(other.cookie)).status, 403)
  const saved = await use(cookie)
  assert.equal(saved.status, 201, saved.text)
  assert.equal((saved.body as { version: string }).version, bindingOf(canvas.document.nodes[0]!).versionId)
  assert.deepEqual((await use(cookie)).body, saved.body)
})
