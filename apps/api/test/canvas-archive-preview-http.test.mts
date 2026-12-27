import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { readPreview } from '../src/canvas-preview-source.ts'
import { sha256Hex } from '../src/imports/index.ts'
import { startCanvasApiHarness } from './support/canvas-http-setup.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import { inviteMember, acceptInvitation, createActiveAccount } from './support/permissions-http-flow.mts'
import {
  canvasPath,
  createCanvas,
  deleteCanvas,
  saveCanvasDocument,
  renameCanvas,
} from './support/canvas-http-client.mts'
import { importArchive, requestArchiveImport } from './support/canvas-archive-http.mts'
import { buildZip } from './support/imports-zip-builder.mts'
import { pixel } from './support/bundle-fixtures.mts'
import { makeWav, makeSyntheticMp4 } from './support/popost-fixtures.mts'

const harness = await startCanvasApiHarness({ withPlatform: true })
after(() => harness.stop())
const { ctx } = harness
assert.ok(harness.platform)
const platform = harness.platform
const owner = await createSyntheticGroup(ctx, 'ic-preview', 'ic')
const media = [
  { id: 'photo:1', mimeType: 'image/png', data: pixel, path: 'files/a.png' },
  { id: 'sound', mimeType: 'audio/wav', data: makeWav(), path: 'files/a.wav' },
  { id: 'clip', mimeType: 'video/mp4', data: makeSyntheticMp4(), path: 'files/a.mp4' },
]

function archive(items = media) {
  const date = '2026-12-24T00:00:00.000Z'
  const files = items.map(({ id, mimeType, path, data }) => ({
    storageKey: 'private:' + id,
    path,
    mimeType,
    bytes: data.length,
    sha256: sha256Hex(data),
  }))
  const nodes = items.map(({ id, mimeType }) => ({
    id,
    type: mimeType.split('/')[0],
    title: id,
    position: { x: 10, y: 10 },
    width: 300,
    height: 240,
    metadata: { storageKey: 'private:' + id },
  }))
  const project = { id: 'synthetic', title: '预览', createdAt: date, updatedAt: date, nodes, connections: [] }
  const manifest = { app: 'infinite-canvas', version: 3, exportedAt: date, projects: [{ project, files }] }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    ...items.map(({ path, data }) => ({ name: path, data })),
  ])
}

async function board(group = owner) {
  return (await importArchive(ctx, group, archive())).canvases[0]!
}
function preview(group: SyntheticGroup, id: string, nodeId: string, range?: string, version = 1) {
  const path =
    canvasPath(group, id) + '/media/preview?version=' + version + '&nodeId=' + encodeURIComponent(nodeId)
  return ctx.client.request(path, {
    cookie: group.account.cookie,
    headers: range === undefined ? {} : { Range: range },
  })
}

test('IC-003 归档无显式引用的媒体按节点与当前版本预览，响应仅含受控字节', async () => {
  const canvas = await board()
  for (const item of media) {
    const response = await preview(owner, canvas.id, item.id)
    assert.equal(response.status, 200)
    assert.deepEqual(response.bytes, item.data)
    for (const [key, value] of Object.entries({
      'content-type': item.mimeType,
      'content-length': String(item.data.length),
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    }))
      assert.equal(response.headers.get(key), value)
    const grant = platform.readGrants.at(-1)!
    assert.equal(grant.purpose, 'preview')
    assert.equal(grant.actorId, owner.account.userId)
    assert.equal(grant.ownerNamespace, owner.namespace)
    assert.doesNotMatch(JSON.stringify([...response.headers]), /private:|sig=|gstub_|https?:/u)
  }
})

test('IC-003 单范围只返回所选字节，拒绝多段、畸形和越界范围', async () => {
  const { id } = await board()
  for (const [range, start, end] of [
    ['bytes=0-0', 0, 0],
    ['bytes=9-21', 9, 21],
    ['bytes=12-', 12, pixel.length - 1],
    ['bytes=-5', pixel.length - 5, pixel.length - 1],
  ] as const) {
    const response = await preview(owner, id, 'photo:1', range)
    assert.equal(response.status, 206)
    assert.deepEqual(response.bytes, pixel.subarray(start, end + 1))
    assert.equal(response.headers.get('content-range'), `bytes ${start}-${end}/${pixel.length}`)
    assert.equal(response.headers.get('content-length'), String(end - start + 1))
  }
  const before = platform.readGrants.length
  for (const range of [
    'bytes=0-1,3-4',
    'bytes=0-' + pixel.length,
    'bytes=' + pixel.length + '-',
    'bytes=-0',
    'bytes=-',
    'bytes=4-1',
    'other=1-2',
    'bytes=1e4-',
    'bytes=99999999999999999-',
  ]) {
    const response = await preview(owner, id, 'photo:1', range)
    assert.equal(response.status, 416)
    assert.equal(response.headers.get('content-range'), 'bytes */' + pixel.length)
  }
  assert.equal(platform.readGrants.length, before)
})

test('IC-DATA 不接受跨空间、伪造摘要、画布外引用、过期画布版本或已回收画布', async () => {
  const canvas = await board()
  const peer = await createSyntheticGroup(ctx, 'ic-preview-peer', 'ic')
  const peerBoard = await board(peer)
  assert.equal((await preview(peer, peerBoard.id, 'photo:1')).status, 200)
  const before = platform.readGrants.length
  assert.equal((await preview(peer, canvas.id, 'photo:1')).status, 404)
  const path = canvasPath(owner, canvas.id) + '/media/preview?'
  assert.equal((await ctx.client.request(path + 'version=1&nodeId=clip')).status, 401)
  for (const query of [
    'nodeId=clip',
    'version=1',
    'version=0&nodeId=clip',
    'version=1e0&nodeId=clip',
    'version=1&version=1&nodeId=clip',
    'version=1&nodeId=clip&storageKey=private:clip',
    'version=1&nodeId=clip&ownerNamespace=x',
  ]) {
    assert.equal((await ctx.client.request(path + query, { cookie: owner.account.cookie })).status, 400)
  }
  const forged = await createCanvas(ctx, owner, { name: '无引用', document: canvas.document })
  assert.equal((await preview(owner, forged.id, 'photo:1')).status, 404)
  assert.equal((await preview(owner, canvas.id, 'unknown', 'bytes=99-')).status, 404)
  const saved = await renameCanvas(ctx, owner, { canvasId: canvas.id, expectedVersion: 1, name: '新版本' })
  assert.equal((await preview(owner, canvas.id, 'clip')).status, 412)
  await deleteCanvas(ctx, owner, { canvasId: canvas.id, expectedVersion: saved.version })
  assert.equal((await preview(owner, canvas.id, 'clip', undefined, saved.version + 1)).status, 404)
  assert.equal(platform.readGrants.length, before)
})

test('IC-003 拒绝节点声明与不可变媒体不符及显式版本错误', async () => {
  let canvas = await board()
  const before = platform.readGrants.length
  const original = canvas.document
  for (const patch of [
    { mimeType: 'image/jpeg' },
    { bytes: 1 },
    { sha256: '0'.repeat(64) },
    { assetReference: { assetId: 'other', versionId: 'other' } },
  ]) {
    const document = structuredClone(original)
    const node = document.nodes.find((n) => n.id === 'photo:1')!
    Object.assign(node.metadata, patch)
    canvas = await saveCanvasDocument(ctx, owner, {
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document,
    })
    assert.equal((await preview(owner, canvas.id, 'photo:1', undefined, canvas.version)).status, 404)
  }
  assert.equal(platform.readGrants.length, before)
})

test('IC-003 错误的上游类型、大小及中断回执不返回媒体或授权', async () => {
  const { id } = await board()
  for (const mode of ['content-type', 'content-length', 'empty', 'midstream-drop'] as const) {
    platform.corruptNextRead(mode)
    const response = await preview(owner, id, 'clip')
    assert.equal(response.status, 502)
    assert.doesNotMatch(response.text, /private:|gstub_|sig=|https?:/u)
  }
  assert.equal((await preview(owner, id, 'clip')).status, 200)
})

test('IC-DATA 只读可看，下载期间撤权则不再返回字节', async () => {
  const group = await createSyntheticGroup(ctx, 'ic-preview-revoke', 'ic')
  const { id } = await board(group)
  const account = await createActiveAccount(ctx, 'icview@example.test', '预览只读')
  await acceptInvitation(
    ctx,
    account.cookie,
    await inviteMember(ctx, group.account.cookie, group.workspaceId, account.email, 'viewer'),
  )
  const viewer = { ...group, account }
  assert.equal((await preview(viewer, id, 'sound')).status, 200)
  assert.equal(platform.readGrants.at(-1)?.actorId, account.userId)
  const gate = platform.pauseNextRead()
  const pending = preview(viewer, id, 'clip')
  try {
    await Promise.race([gate.firstChunk, pending.then(() => assert.fail('未收到读取请求'))])
    const revoked = await ctx.client.request('/v1/workspaces/' + group.workspaceId + '/entitlements/ic', {
      method: 'DELETE',
      cookie: group.account.cookie,
    })
    assert.equal(revoked.status, 200)
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 403)
  const count = platform.requests.length
  assert.equal((await preview(viewer, id, 'clip', 'bytes=1-2')).status, 403)
  assert.equal(platform.requests.length, count)
})

test('IC-003 冒充 PNG 的 SVG 与 HTML 在导入、整读和跳读时均拒绝', async (t) => {
  for (const markup of [
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
    '<!doctype html><title>synthetic</title>',
  ]) {
    const bytes = archive([
      { id: 'spoof', mimeType: 'image/png', data: Buffer.from(markup), path: 'files/s.png' },
    ])
    const response = await requestArchiveImport(ctx, owner, bytes)
    assert.equal(response.status, 422)
    assert.match(response.text, /ASSET_CONTENT_INVALID/u)
    const data = Buffer.from(markup)
    const source = { versionId: 'v1', sha256: sha256Hex(data), bytes: data.length, contentType: 'image/png' }
    const mock = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      const partial = new Headers(init.headers).has('Range')
      const body = partial ? data.subarray(0, 12) : data
      return new Response(new Uint8Array(body), {
        status: partial ? 206 : 200,
        headers: {
          'content-length': String(body.length),
          'content-type': 'image/png',
          ...(partial ? { 'content-range': 'bytes 0-11/' + data.length } : {}),
        },
      })
    })
    try {
      for (const range of [undefined, { start: 14, end: 16 }]) {
        await assert.rejects(readPreview({ ...localGrant(), source, range }), {
          code: 'PLATFORM_RESPONSE_INVALID',
        })
      }
    } finally {
      mock.mock.restore()
    }
  }
})

test('IC-DATA 读取中画布版本更新、平台待删除与过期版本拒绝', async () => {
  const group = await createSyntheticGroup(ctx, 'ic-preview-version', 'ic')
  const { id } = await board(group)
  const gate = platform.pauseNextRead()
  const pending = preview(group, id, 'photo:1')
  try {
    await Promise.race([gate.firstChunk, pending.then(() => assert.fail('未收到读取请求'))])
    await renameCanvas(ctx, group, { canvasId: id, expectedVersion: 1, name: '已切换' })
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 412)
  for (const node of ['clip', 'sound']) {
    assert.equal((await preview(group, id, node, undefined, 2)).status, 200)
    const versionId = platform.readGrants.at(-1)!.versionId
    const count = platform.readGrants.length
    assert.ok(
      node === 'clip' ? platform.markPendingDelete(versionId) : platform.ageVersion(versionId, 172800000),
    )
    assert.equal((await preview(group, id, node, undefined, 2)).status, 404)
    assert.equal(platform.readGrants.length, count)
  }
})

test('IC-003 错版、错用途、过期、非受控地址不发起媒体读取，拒绝错误区间和摘要', async (t) => {
  const { baseUrl, grant } = localGrant()
  const source = { versionId: 'v1', sha256: sha256Hex(pixel), bytes: pixel.length, contentType: 'image/png' }
  const input = { source, grant, baseUrl, range: undefined }
  const headers = { 'content-type': 'image/png', 'content-length': String(pixel.length) }
  const fake = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(new Uint8Array(pixel), { headers }),
  )
  const failure = { code: 'PLATFORM_RESPONSE_INVALID' }
  for (const change of [
    { method: 'POST' },
    { purpose: 'transfer' },
    { versionId: 'v2' },
    { expiresAt: 'invalid' },
    { expiresAt: '2000-01-01T00:00:00Z' },
    { url: baseUrl + '/other' },
    { url: 'http://127.0.0.1:4321/v1/cos/grants/test' },
    { url: 'data:image/png,invalid' },
  ]) {
    await assert.rejects(readPreview({ ...input, grant: { ...grant, ...change } }), failure)
  }
  assert.equal(fake.mock.callCount(), 0)
  await assert.rejects(readPreview({ ...input, source: { ...source, sha256: '0'.repeat(64) } }), failure)
  const range = { start: 0, end: 15 }
  await assert.rejects(readPreview({ ...input, range }), failure)
  fake.mock.mockImplementation(
    async () =>
      new Response(new Uint8Array(pixel.subarray(0, 16)), {
        status: 206,
        headers: { ...headers, 'content-length': '16', 'content-range': 'bytes 1-16/' + pixel.length },
      }),
  )
  await assert.rejects(readPreview({ ...input, range }), failure)
})

test('IC-003 仅从配置的中台反向代理前缀读取预览', async (t) => {
  const { baseUrl, grant } = localGrant()
  const source = { versionId: 'v1', sha256: sha256Hex(pixel), bytes: pixel.length, contentType: 'image/png' }
  const input = { source, baseUrl: baseUrl + '/platform-api', range: undefined }
  const headers = { 'content-type': 'image/png', 'content-length': String(pixel.length) }
  const fetcher = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(new Uint8Array(pixel), { headers }),
  )
  const url = input.baseUrl + '/v1/cos/grants/test'
  assert.deepEqual(await readPreview({ ...input, grant: { ...grant, url } }), pixel)
  await assert.rejects(readPreview({ ...input, grant }), { code: 'PLATFORM_RESPONSE_INVALID' })
  assert.equal(fetcher.mock.callCount(), 1)
})

function localGrant() {
  const baseUrl = 'http://127.0.0.1:1234'
  const grant = {
    url: baseUrl + '/v1/cos/grants/test',
    grantId: 'test',
    versionId: 'v1',
    purpose: 'preview',
    method: 'GET',
    expiresAt: new Date(Date.now() + 30000).toISOString(),
  }
  return { baseUrl, grant }
}
