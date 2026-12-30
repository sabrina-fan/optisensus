import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { randomBytes, createHash } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { buildCanvasArchiveZip } from '../src/canvas-archive-zip.ts'
import { assetsPath, referenceOf } from './support/assets-http-flow.mts'
import {
  createActiveAccount,
  acceptInvitation,
  inviteMember,
  revokeEntitlement,
} from './support/permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  canvasPath,
  canvasOf,
  deleteCanvas,
  saveCanvasDocument,
  createCanvas,
  openCanvas,
  type CanvasProjectView,
} from './support/canvas-http-client.mts'

function chunk(type: string, data: Buffer) {
  const out = Buffer.alloc(data.length + 12)
  out.writeUInt32BE(data.length)
  out.write(type, 4)
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}
export function png(width = 2, height = 3) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const stride = 1 + width * 3
  const rows = randomBytes(stride * height)
  for (let i = 0; i < height; i++) rows[i * stride] = 0
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
type Env = Awaited<ReturnType<typeof startApiHttpTestEnvironment>>
test('IC-002/003 画布 PNG 持久化', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'canvaspng',
    label: 'canvas-png',
    partSizeBytes: 4 * 1024 * 1024,
  })
  t.after(() => env.stop())
  await t.test('IC-002/003 大 PNG 写入、授权引用与回读', (ctx) => largeImage(env, ctx))
  await t.test('IC-003 同一原图单张派生和批量切图的授权、重放、冲突与撤权', () => splitImage(env))
  await t.test('IC-003 ZIP STORE 64 张合计 4096²、同内容独立绑定与超限保护', () => limits(env))
  await t.test('IC-003 切图后续持有失败不落半批，重放时复核源图授权', (ctx) => holdFailure(env, ctx))
})

export async function setup(env: Env, label: string) {
  const ctx = createTestFlowContext(env)
  const owner = await createSyntheticGroup(ctx, label, 'ic')
  const cookie = owner.account.cookie
  const board = await createCanvas(ctx, owner, { name: 'PNG' })
  const path = canvasPath(owner, board.id)
  const post = (q: string, rawBody: Buffer, type = 'image/png', actor = cookie) =>
    ctx.client.request(path + '/media/png?' + q, {
      method: 'POST',
      cookie: actor,
      rawBody,
      headers: { 'Content-Type': type },
    })
  return { env, ctx, owner, cookie, board, path, post }
}
type Scenario = Awaited<ReturnType<typeof setup>>

async function largeImage(environment: Env, t: TestContext) {
  const scenario = await setup(environment, 'photo')
  const { ctx, owner, cookie, board, path } = scenario
  const bytes = png(4096, 2160)
  const query = 'expectedVersion=1&nodeId=photo&x=4.5&y=-1&sha256=' + sha(bytes)
  const submit = () => scenario.post(query, bytes)
  const result = await submit()
  assert.equal(result.status, 200)
  const { canvas } = result.body as { canvas: CanvasProjectView }
  assert.equal(canvas.version, 2)
  assert.ok(result.bytes.length < 4096)
  assert.deepEqual(await openCanvas(ctx, owner, board.id), canvas)
  const preview = await ctx.client.request(path + '/media/preview?version=2&nodeId=photo', { cookie })
  assert.equal(preview.status, 200)
  assert.equal(sha(preview.bytes), sha(bytes))
  assert.deepEqual((await submit()).body, result.body)
  await verifyProject(t, scenario, canvas)
}
async function verifyProject(
  t: TestContext,
  { env, ctx, owner, cookie, board }: Scenario,
  canvas: CanvasProjectView,
) {
  const assets = await connectAssets(env)
  t.after(() => assets.disconnect())
  const { workspaceId, namespace } = owner
  const { assetId, versionId, referenceId, versionLinkId } = binding(canvas, 0)
  const active = await assets.referenceFor(board.id, assetId, workspaceId, namespace)
  assert.equal(active?.state, 'active')
  assert.equal(active?.id, referenceId)
  assert.equal(active?.platformVersionId, versionId)
  assert.equal(active?.versionLinkId, versionLinkId)
  assert.ok(env.platform.isHeld(versionId, active!.holderId))
  assert.equal(env.platform.version(versionId)?.retentionClass, 'temp')
  assert.equal(canvas.document.nodes[0]!.metadata.dataUrl, undefined)
  const project = await createNamedProject(ctx, owner, '独立项目')
  const projectRef = () => assets.referenceFor(project.id, assetId, workspaceId, namespace)
  assert.equal(await projectRef(), null)
  const attach = (id: string, version: string) =>
    ctx.client.request(assetsPath(owner, id) + '/' + assetId + '/references', {
      method: 'POST',
      cookie,
      body: { versionId: version },
    })
  assert.equal((await attach(board.id, versionId)).status, 403)
  assert.ok((await attach(project.id, 'ver_wrong')).status >= 400)
  assert.equal(await projectRef(), null)
  const ref = referenceOf(await attach(project.id, versionId), 201)
  assert.equal(ref.state, 'active')
  assert.equal(ref.versionId, versionId)
  assert.notEqual(ref.id, referenceId)
  assert.equal((await projectRef())?.id, ref.id)
  const other = await createCanvas(ctx, owner, { name: '隔离' })
  const spoof = await saveCanvasDocument(ctx, owner, {
    canvasId: other.id,
    expectedVersion: 1,
    document: canvas.document,
  })
  const otherPath = canvasPath(owner, spoof.id)
  assert.equal(
    (await ctx.client.request(otherPath + '/media/preview?version=2&nodeId=photo', { cookie })).status,
    404,
  )
  await deleteCanvas(ctx, owner, { canvasId: board.id, expectedVersion: 2 })
  assert.equal(env.platform.isHeld(versionId, active!.holderId), false)
  assert.deepEqual(env.platform.activeHolds(versionId), ['ref:' + ref.id])
}

export async function connectAssets(env: Env) {
  const mod = (await import(
    new URL('../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../src/asset-store.ts')
  return mod.connectAssetStore(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
}
export function binding(canvas: CanvasProjectView, index: number) {
  return canvas.document.nodes[index]!.metadata.assetReference as {
    assetId: string
    referenceId: string
    versionId: string
    versionLinkId: string
  }
}

function bundle(images: Buffer[], ids = images.map((_, i) => 'tile:' + i)) {
  const items = images.map((bytes, i) => ({ nodeId: ids[i], sha256: sha(bytes), x: i + 0.5, y: -i }))
  return buildCanvasArchiveZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify({ items })) },
    ...images.map((data, i) => ({ name: i + '.png', data })),
  ])
}

async function splitImage(environment: Env) {
  const scenario = await setup(environment, 'tiles')
  const { ctx, owner, cookie, post } = scenario
  const original = png()
  const one = 'expectedVersion=1&nodeId=source&x=0&y=0&sha256=' + sha(original)
  for (const q of [
    one.replace('x=0', 'x=Infinity'),
    one.replace('x=0', 'x=0x10'),
    one + '&x=3',
    one.replace('=source', '=a/b'),
    one + '&url=https%3A%2F%2Finvalid.test',
    one.replace(sha(original), '0'.repeat(64)),
  ]) {
    assert.equal((await post(q, original)).status, 400)
  }
  const first = canvasOf(await post(one, original))
  const tile = png()
  const two = 'expectedVersion=2&sourceNodeId=source&nodeId=clone&x=-0.5&y=1&sha256=' + sha(tile)
  assert.equal((await post(two.replace('=source', '=missing'), tile)).status, 412)
  const second = canvasOf(await post(two, tile))
  assert.notEqual(binding(second, 1).assetId, binding(first, 0).assetId)
  assert.deepEqual(
    second.document.edges.map((e) => [e.fromNodeId, e.toNodeId]),
    [['source', 'clone']],
  )
  assert.equal((await post(one, original)).status, 412)
  assert.equal((await post(two.replace('y=1', 'y=2'), tile)).status, 412)
  const member = await createActiveAccount(ctx, 'png-member@example.test', '切图成员')
  await acceptInvitation(
    ctx,
    member.cookie,
    await inviteMember(ctx, cookie, owner.workspaceId, member.email, 'member'),
  )
  assert.equal((await post(two, tile, 'image/png', member.cookie)).status, 412)
  await checkTiles(scenario, second, tile)
}
async function checkTiles(scenario: Scenario, second: CanvasProjectView, tile: Buffer) {
  const { ctx, owner, cookie, board, path, post, env } = scenario
  const query = 'expectedVersion=3&sourceNodeId=source'
  const send = (data: Buffer, q = query) => post(q, data, 'application/octet-stream')
  const parts = [png(), png()]
  const data = bundle(parts)
  const start = env.platform.holdEvents.length
  const compressed = Buffer.from(data)
  compressed.writeUInt16LE(8, 8)
  const corrupt = Buffer.from(tile)
  corrupt[30] = 0xff ^ corrupt[30]!
  const pathEntry = Buffer.from(data)
  pathEntry.write('../.x', pathEntry.indexOf('0.png'))
  for (const bad of [
    bundle(parts, ['same', 'same']),
    bundle([png(), Buffer.from('bad')]),
    data.subarray(1),
    compressed,
    bundle([corrupt]),
    pathEntry,
    bundle(Array(65).fill(tile)),
  ]) {
    assert.equal((await send(bad)).status, 400)
  }
  assert.equal((await send(data, 'expectedVersion=3')).status, 400)
  assert.equal(env.platform.holdEvents.length, start)
  assert.deepEqual(await openCanvas(ctx, owner, board.id), second)
  const [a, b] = await Promise.all([send(data), send(data)])
  const third = canvasOf(a)
  assert.deepEqual(canvasOf(b), third)
  assert.equal(third.version, 4)
  assert.deepEqual(
    third.document.nodes.map((n) => n.id),
    ['source', 'clone', 'tile:0', 'tile:1'],
  )
  assert.deepEqual(
    third.document.edges.map((e) => [e.fromNodeId, e.toNodeId]),
    [
      ['source', 'clone'],
      ['source', 'tile:0'],
      ['source', 'tile:1'],
    ],
  )
  for (const [i, part] of parts.entries()) {
    const preview = await ctx.client.request(path + '/media/preview?version=4&nodeId=tile:' + i, { cookie })
    assert.equal(preview.status, 200)
    assert.equal(sha(preview.bytes), sha(part))
  }
  await race(scenario, second, third, parts)
}
async function race(
  { env, post, ctx, owner, cookie, board }: Scenario,
  second: CanvasProjectView,
  third: CanvasProjectView,
  parts: Buffer[],
) {
  const held = () =>
    env.platform.holdEvents
      .filter(
        (e) =>
          e.ownerNamespace === owner.namespace &&
          e.action === 'acquire' &&
          env.platform.isHeld(e.versionId, e.holderId),
      )
      .map((e) => e.versionId)
      .sort()
  assert.deepEqual(held(), third.document.nodes.map((_, i) => binding(third, i).versionId).sort())
  const conflict = bundle(parts, ['later1', 'later2'])
  const racing = (v: number) =>
    post('expectedVersion=' + v + '&sourceNodeId=source', conflict, 'application/octet-stream')
  const gate = env.platform.pauseNextHold()
  const pending = racing(4)
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未取得持有 ' + r.status))])
    await saveCanvasDocument(ctx, owner, {
      canvasId: board.id,
      expectedVersion: 4,
      document: second.document,
    })
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 412)
  assert.equal(
    (await post('expectedVersion=3&sourceNodeId=source', bundle(parts), 'application/octet-stream')).status,
    412,
  )
  const latest = await openCanvas(ctx, owner, board.id)
  assert.deepEqual(latest.document, second.document)
  assert.equal(latest.version, 5)
  const keep = second.document.nodes.map((_, i) => binding(second, i).versionId).sort()
  assert.deepEqual(held(), keep)
  const revoke = env.platform.pauseNextHold()
  const denied = racing(5)
  try {
    await Promise.race([revoke.started, denied.then((r) => assert.fail('未取得持有 ' + r.status))])
    await revokeEntitlement(ctx, cookie, owner.workspaceId, 'ic')
  } finally {
    revoke.release()
  }
  assert.equal((await denied).status, 403)
  assert.deepEqual(held(), keep)
}

function solid(width: number, height: number) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 6], 8)
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((width * 4 + 1) * height))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function limits(environment: Env) {
  const scenario = await setup(environment, 'limits')
  const { post, env, board, ctx, owner } = scenario
  const image = png()
  const one = 'expectedVersion=1&nodeId=source&x=0&y=0&sha256=' + sha(image)
  const source = canvasOf(await post(one, image))
  const send = (body: Buffer) =>
    post('expectedVersion=2&sourceNodeId=source', body, 'application/octet-stream')
  const tile = solid(512, 512)
  const tiles = Array<Buffer>(64).fill(tile)
  const start = env.platform.holdEvents.length
  assert.equal((await send(bundle([...tiles.slice(1), solid(513, 512)]))).status, 400)
  assert.equal((await send(Buffer.alloc(64 * 1024 * 1024 + 1))).status, 413)
  assert.deepEqual(await openCanvas(ctx, owner, board.id), source)
  assert.equal(env.platform.holdEvents.length, start)
  const batch = bundle(
    tiles,
    tiles.map((_, i) => ':' + i),
  )
  const result = canvasOf(await send(batch))
  assert.equal(result.version, 3)
  assert.equal(result.document.nodes.length, 65)
  assert.equal(result.document.edges.length, 64)
  assert.equal(new Set(result.document.nodes.map((_, i) => binding(result, i).versionId)).size, 65)
  assert.deepEqual(canvasOf(await send(batch)), result)
  assert.equal(env.platform.holdEvents.length, start + 64)
  await deleteCanvas(ctx, owner, { canvasId: board.id, expectedVersion: 3 })
  for (const [i] of result.document.nodes.entries())
    assert.deepEqual(env.platform.activeHolds(binding(result, i).versionId), [])
}

async function holdFailure(environment: Env, t: TestContext) {
  const { env, ctx, owner, board, post } = await setup(environment, 'hold')
  const source = png()
  const first = canvasOf(await post('expectedVersion=1&nodeId=root&x=0&y=0&sha256=' + sha(source), source))
  const assets = await connectAssets(env)
  t.after(() => assets.disconnect())
  const parts = [png(), png()]
  const send = () => post('expectedVersion=2&sourceNodeId=root', bundle(parts), 'application/octet-stream')
  const gate = env.platform.pauseNextHold()
  const start = env.platform.holdEvents.length
  const pending = send()
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有阶段 ' + r.status))])
    env.platform.failNext('hold')
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 503)
  assert.deepEqual(await openCanvas(ctx, owner, board.id), first)
  const { workspaceId, namespace } = owner
  const events = env.platform.holdEvents.slice(start).filter((e) => e.action === 'acquire')
  assert.deepEqual(
    events.map((e) => e.outcome),
    ['active', 'fault'],
  )
  for (const event of events) {
    assert.deepEqual(env.platform.activeHolds(event.versionId), [])
    assert.equal(env.platform.version(event.versionId)?.retentionClass, 'temp')
    assert.equal(await assets.versionLinkByPlatformId(event.versionId, workspaceId, namespace), null)
  }
  const saved = canvasOf(await send())
  const target = binding(saved, 1)
  assert.ok(env.platform.ageVersion(target.versionId, 2 * 86400000))
  const preview = () =>
    ctx.client.request(canvasPath(owner, board.id) + '/media/preview?version=3&nodeId=tile:0', {
      cookie: owner.account.cookie,
    })
  const reloaded = await preview()
  assert.equal(reloaded.status, 200)
  assert.equal(sha(reloaded.bytes), sha(parts[0]!))
  assert.deepEqual(canvasOf(await send()), saved)
  const { assetId, referenceId } = binding(first, 0)
  await assets.setReferenceState(
    { workspaceId, ownerNamespace: namespace, projectId: board.id, assetId, referenceId },
    'released',
  )
  assert.equal((await send()).status, 404)
  assert.deepEqual(await openCanvas(ctx, owner, board.id), saved)
  assert.ok(env.platform.markPendingDelete(target.versionId))
  assert.equal((await preview()).status, 404)
}
