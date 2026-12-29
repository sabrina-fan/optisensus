import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { bundleFixture, bundleItem, pixel } from './support/bundle-fixtures.mts'
import { startRemakePlanHarness } from './support/remake-plan-http-harness.mts'
import { flowAdminRequest } from './support/platform-admin-http.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import {
  acceptInvitation,
  assertRoleForbidden,
  assertWorkbenchForbidden,
  inviteMember,
  revokeEntitlement,
} from './support/permissions-http-flow.mts'
import { buildZip } from './support/imports-zip-builder.mts'
import { exportArchive, importArchive, requestArchiveImport } from './support/canvas-archive-http.mts'
import {
  assertCanvasFailure,
  listCanvases,
  openCanvas,
  renameCanvas,
  type CanvasProjectView,
} from './support/canvas-http-client.mts'

const files = bundleFixture()
after(files.close)
const harness = await startRemakePlanHarness()
after(() => harness.close())
await harness.restart({ OPTISENSUS_BUNDLE_ROOT: files.root })
const ctx = harness.context()
const owner = await createSyntheticGroup(ctx, 'ic-data-owner', 'ic')
const peer = await createSyntheticGroup(ctx, 'ic-data-peer', 'ic')

const image = files.asset(pixel, 'file-0')
const ueBytes = Buffer.from('glTF' + 'synthetic-ue-mannequin')
const ueMedia = files.asset(ueBytes, 'model', 'shared', 'model/gltf-binary')
const ueModel = {
  key: 'ue-mannequin-retopology',
  title: 'UE 人偶（重拓扑）',
  author: 'William Luque',
  source: 'https://sketchfab.com/3d-models/ue-mannequin-retopology-5394d9f894374a2ab7c57a21929ce4c2',
  license: 'Sketchfab Standard License',
  licenseUrl: 'https://sketchfab.com/licenses',
  usage: '仅限经授权的公司内部导演台使用。模型由受控服务提供，禁止独立分发。',
  mimeType: 'model/gltf-binary',
  bytes: ueMedia.bytes,
  sha256: ueMedia.sha256,
  version: 1,
}
const shape = { position: { x: 0, y: 0 }, width: 320, height: 220 }
const date = '2026-12-23T00:00:00.000Z'
const project = {
  id: 'synthetic',
  title: '合成跟练',
  createdAt: date,
  updatedAt: date,
  nodes: [
    { ...shape, id: 'group', type: 'group', title: '分组' },
    {
      ...shape,
      id: 'source',
      type: 'image',
      title: '参考图',
      metadata: { storageKey: 'image:cover', groupId: 'group' },
    },
    { ...shape, id: 'pending', type: 'video', title: '待生成', metadata: { prompt: '合成日出' } },
  ],
  connections: [{ id: 'link', fromNodeId: 'source', toNodeId: 'pending' }],
}
const file = {
  storageKey: 'image:cover',
  path: 'files/0.png',
  mimeType: 'image/png',
  bytes: pixel.length,
  sha256: image.sha256,
}
const payload = { project, files: [file], timeSource: 'original' }
const release = files.release([
  { ...bundleItem('demo', [image]), kind: 'ic-canvas', title: project.title, payload },
  {
    ...bundleItem('ue-mannequin-retopology', [ueMedia]),
    kind: 'ic-model',
    title: 'UE 人偶（重拓扑）',
    payload: { labels: { model: 'UE 人偶（重拓扑）' }, model: ueModel },
  },
])

function admin(path: string, body: object) {
  return flowAdminRequest(ctx, '/v1/admin/bundles' + path, { method: 'POST', body })
}

function request(group: SyntheticGroup, suffix = '', body?: object, range?: string) {
  return ctx.client.request(
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/ic/bundles' + suffix,
    {
      cookie: group.account.cookie,
      ...(body && { method: 'POST', body }),
      ...(range && { headers: { Range: range } }),
    },
  )
}

type Summary = { id: string; kind: string; visibility: string }
type ModelMedia = { key: string; visibility: string; contentType: string; sha256: string; bytes: number }
type Item = Summary & { payload: Record<string, unknown>; media: ModelMedia[] }

async function shelf(group: SyntheticGroup) {
  const res = await request(group)
  assert.equal(res.status, 200, res.text)
  return res.body as { items: Summary[]; canWrite: boolean }
}

async function item(group: SyntheticGroup, path: string, body?: object) {
  const res = await request(group, path, body)
  assert.equal(res.status, 200, res.text)
  return (res.body as { item: Item }).item
}

async function publish() {
  const preview = await admin('/preflight', { release })
  assert.equal(preview.status, 200, preview.text)
  const { digest, counts, rows } = preview.body as {
    digest: string
    counts: unknown
    rows: { key: string; status: string; reason: string }[]
  }
  const model = rows.find((r) => r.key === 'ue-mannequin-retopology')
  assert.equal(model?.status, 'shared')
  assert.equal(model?.reason, 'approved')
  assert.deepEqual(counts, { discovered: 2, shared: 2, personal: 0, held: 0, failed: 0, excluded: 0 })
  const args = { release, digest, targetUserId: null }
  assert.equal((await admin('/publish', args)).status, 201)
  assert.equal((await admin('/publish', args)).status, 200)
  const { items } = await shelf(owner)
  assert.deepEqual(
    items.map((i) => [i.kind, i.visibility]),
    [
      ['ic-canvas', 'shared'],
      ['ic-model', 'shared'],
    ],
  )
  return {
    canvas: '/' + items.find((i) => i.kind === 'ic-canvas')!.id,
    model: '/' + items.find((i) => i.kind === 'ic-model')!.id,
  }
}

async function checkModel(group: SyntheticGroup, path: string) {
  const detail = await item(group, path)
  assert.equal(detail.kind, 'ic-model')
  assert.equal(detail.visibility, 'shared')
  assert.deepEqual((detail.payload as { labels: unknown }).labels, { model: 'UE 人偶（重拓扑）' })
  assert.deepEqual((detail.payload as { model: unknown }).model, ueModel)
  assert.deepEqual(detail.media, [ueMedia])
  const text = JSON.stringify(detail)
  assert.ok(!text.includes('InfiniteCanvas/web/public/'))
  assert.ok(!text.includes('/Users/'))
  const media = await request(group, path + '/media/model')
  assert.equal(media.status, 200, media.text)
  assert.deepEqual(media.bytes, ueBytes)
  assert.equal(media.headers.get('content-type'), 'model/gltf-binary')
  assert.equal(media.headers.get('content-length'), String(ueBytes.length))
  assert.equal(media.headers.get('accept-ranges'), 'bytes')
  assert.match(media.headers.get('cache-control') ?? '', /no-store/u)
  assert.equal(media.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(media.headers.get('cross-origin-resource-policy'), 'same-origin')
  assert.match(media.headers.get('content-security-policy') ?? '', /sandbox/u)
  const part = await request(group, path + '/media/model', undefined, 'bytes=0-7')
  assert.equal(part.status, 206)
  assert.deepEqual(part.bytes, ueBytes.subarray(0, 8))
  assert.equal(part.headers.get('content-length'), '8')
  assert.equal(part.headers.get('content-range'), `bytes 0-7/${ueBytes.length}`)
  const beyond = await request(group, path + '/media/model', undefined, `bytes=${ueBytes.length}-`)
  assert.equal(beyond.status, 416)
  assert.equal(beyond.headers.get('content-range'), `bytes */${ueBytes.length}`)
  assert.equal((await request(group, path + '/media/model', undefined, 'bytes=0-1,4-5')).status, 416)
}

async function inviteViewer() {
  const invitation = await inviteMember(
    ctx,
    owner.account.cookie,
    owner.workspaceId,
    peer.account.email,
    'viewer',
  )
  await acceptInvitation(ctx, peer.account.cookie, invitation)
  return { ...owner, account: peer.account }
}

async function checkCopies(path: string, viewer: SyntheticGroup, modelPath: string) {
  const copy = { requestId: 'copy-demo' }
  const a = await item(owner, path + '/copy', copy)
  const b = await item(peer, path + '/copy', copy)
  assert.notEqual(a.id, b.id)
  assert.equal(a.visibility, 'copy')
  assert.equal(b.visibility, 'copy')
  const visible = await shelf(viewer)
  assert.equal(visible.canWrite, false)
  assert.deepEqual(visible.items.map((row) => '/' + row.id).sort(), [path, modelPath].sort())
  assert.deepEqual(await item(owner, path + '/copy', copy), a)
  assert.equal((await item(viewer, path)).visibility, 'shared')
  assertRoleForbidden(await request(viewer, path + '/copy', copy))
  for (const id of [a.id, b.id]) {
    assert.equal((await request(viewer, '/' + id)).status, 404)
    assert.equal((await request(viewer, '/' + id + '/media/file-0')).status, 404)
  }
  assert.deepEqual((await request(viewer, path + '/media/file-0')).bytes, pixel)
  const part = await request(viewer, path + '/media/file-0', undefined, 'bytes=0-7')
  assert.equal(part.status, 206)
  assert.deepEqual(part.bytes, pixel.subarray(0, 8))
  return '/' + a.id
}

async function revoke(path: string, modelPath: string, copy: string, viewer: SyntheticGroup) {
  await revokeEntitlement(ctx, owner.account.cookie, owner.workspaceId, 'ic')
  for (const group of [owner, viewer]) {
    for (const suffix of [
      '',
      path,
      path + '/media/file-0',
      modelPath,
      modelPath + '/media/model',
      copy,
      copy + '/media/file-0',
    ]) {
      assertWorkbenchForbidden(await request(group, suffix), [project.title, image.sha256])
    }
    assertWorkbenchForbidden(await request(group, path + '/media/file-0', undefined, 'bytes=0-7'))
    assertWorkbenchForbidden(await request(group, path + '/copy', { requestId: 'after-revoke' }))
    assertWorkbenchForbidden(
      await request(group, copy + '/save', { expectedRevision: 1, title: '拒绝修改', payload }),
    )
  }
  assert.deepEqual((await item(peer, path)).payload, payload)
  await checkModel(peer, modelPath)
}

async function readArchive(group: SyntheticGroup, path: string) {
  const shared = await item(group, path)
  assert.deepEqual(shared.payload, payload)
  const media = await request(group, path + '/media/file-0')
  assert.equal(media.status, 200)
  assert.deepEqual(media.bytes, pixel)
  const { project, files } = shared.payload
  const manifest = { app: 'infinite-canvas', version: 3, exportedAt: date, projects: [{ project, files }] }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: file.path, data: media.bytes },
  ])
}

async function importBoard(group: SyntheticGroup, bytes: Buffer) {
  const { canvases } = await importArchive(ctx, group, bytes)
  assert.equal(canvases.length, 1)
  const canvas = canvases[0]!
  const { nodes, edges, media } = canvas.document
  assert.equal(nodes.length, 3)
  assert.equal(nodes.find((n) => n.id === 'source')?.metadata.groupId, 'group')
  const pending = nodes.find((n) => n.id === 'pending')
  assert.equal(pending?.metadata.prompt, '合成日出')
  assert.equal(pending?.metadata.storageKey, undefined)
  assert.deepEqual(
    edges.map((e) => [e.fromNodeId, e.toNodeId]),
    [['source', 'pending']],
  )
  assert.deepEqual(
    media.map((m) => [m.storageKey, m.sha256]),
    [[file.storageKey, image.sha256]],
  )
  return canvas
}

async function checkOwnership(path: string, viewer: SyntheticGroup) {
  const bytes = await readArchive(owner, path)
  assertRoleForbidden(await requestArchiveImport(ctx, viewer, bytes))
  assert.deepEqual(await listCanvases(ctx, owner), [])
  const a = await importBoard(owner, bytes)
  const b = await importBoard(peer, await readArchive(peer, path))
  assert.notEqual(a.id, b.id)
  const mine = await renameCanvas(ctx, owner, { canvasId: a.id, expectedVersion: 1, name: '甲空间副本' })
  const theirs = await renameCanvas(ctx, peer, { canvasId: b.id, expectedVersion: 1, name: '乙空间副本' })
  assert.equal(mine.version, 2)
  assert.equal(theirs.version, 2)
  assert.equal((await openCanvas(ctx, viewer, a.id)).name, '甲空间副本')
  assert.equal((await openCanvas(ctx, peer, b.id)).name, '乙空间副本')
  assertCanvasFailure(await exportArchive(ctx, peer, a.id), 404, 'CANVAS_PROJECT_NOT_FOUND', [mine.name])
  assertCanvasFailure(await exportArchive(ctx, viewer, b.id), 404, 'CANVAS_PROJECT_NOT_FOUND', [theirs.name])
  assert.deepEqual((await item(owner, path)).payload, payload)
  return { mine, theirs, bytes }
}

async function withdraw(path: string, modelPath: string, theirs: CanvasProjectView) {
  assert.equal((await admin('/' + release + '/withdraw', {})).status, 200)
  for (const suffix of [path, path + '/media/file-0', modelPath, modelPath + '/media/model'])
    assert.equal((await request(peer, suffix)).status, 404)
  assert.equal((await request(peer, path + '/copy', { requestId: 'withdrawn' })).status, 404)
  const exported = await exportArchive(ctx, peer, theirs.id)
  assert.equal(exported.status, 200)
  assert.equal(exported.headers.get('x-canvas-version'), '2')
  const restored = await importBoard(peer, exported.bytes)
  assert.notEqual(restored.id, theirs.id)
  assert.equal(restored.name, '乙空间副本')
  assert.deepEqual(restored.document, theirs.document)
  assert.deepEqual(await openCanvas(ctx, peer, theirs.id), theirs)
}

test('IC-DATA 两员工共享只读原件，个人副本按员工与空间隔离，撤权后拒绝访问，撤回后合法画布仍可导出再导入', async () => {
  const { canvas: path, model: modelPath } = await publish()
  await checkModel(owner, modelPath)
  await checkModel(peer, modelPath)
  assert.equal(
    (
      await ctx.client.request(
        '/v1/workbench/workspaces/' +
          owner.workspaceId +
          '/workbenches/ic/bundles' +
          modelPath +
          '/media/model',
      )
    ).status,
    401,
  )
  const cy = await createSyntheticGroup(ctx, 'ic-data-cy', 'cy')
  assertWorkbenchForbidden(await request(cy, modelPath))
  const cyShelf = await ctx.client.request(
    '/v1/workbench/workspaces/' + cy.workspaceId + '/workbenches/cy/bundles',
    { cookie: cy.account.cookie },
  )
  assert.equal(cyShelf.status, 200, cyShelf.text)
  assert.ok(!JSON.stringify(cyShelf.body).includes(ueModel.sha256))
  const viewer = await inviteViewer()
  const copy = await checkCopies(path, viewer, modelPath)
  const { mine, theirs, bytes } = await checkOwnership(path, viewer)
  await revoke(path, modelPath, copy, viewer)
  for (const group of [owner, viewer]) {
    assertWorkbenchForbidden(await exportArchive(ctx, group, mine.id), [mine.name])
    assertWorkbenchForbidden(await requestArchiveImport(ctx, group, bytes))
  }
  await withdraw(path, modelPath, theirs)
})
