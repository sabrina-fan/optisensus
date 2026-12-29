import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { exportCanvasArchive } from '../src/canvas-archive-export.ts'
import type {
  CanvasDirectorProject,
  CanvasDocument,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasProject,
} from '../src/canvas/index.ts'
import {
  CanvasError,
  captureDirectorFrame,
  createEmptyCanvasDocument,
  parseCanvasDirectorProject,
} from '../src/canvas/index.ts'
import { parseImportArchive, sha256Hex } from '../src/imports/index.ts'
import { exportArchive, importArchive } from './support/canvas-archive-http.mts'
import { createCanvas, openCanvas, saveCanvasDocument } from './support/canvas-http-client.mts'
import { startCanvasApiHarness } from './support/canvas-http-setup.mts'
import { createActiveAccount, createWorkspace, grantEntitlement } from './support/permissions-http-flow.mts'

function chunk(kind: string, bytes: Buffer) {
  const data = Buffer.concat([Buffer.from(kind), bytes])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(bytes.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(data))
  return Buffer.concat([size, data, crc])
}

function pngFrame(width = 1280, height = 720, extra = 0) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 6], 8)
  const stride = width * 4 + 1
  const pixels = Buffer.alloc(height * stride + extra)
  for (let y = 0; y < height; y++) pixels[y * stride] = 1
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const png = pngFrame()
const camera = {
  id: 'cam_1',
  name: '机位 1',
  fov: 45,
  aspectRatio: '16:9',
  transform: { position: [0, 1, 5], rotation: [0, 0, 0] },
}

function shotDocument(width = 1280, height = 720, aspectRatio = '16:9', frame = png) {
  const source = { ...camera, aspectRatio }
  const doc = createEmptyCanvasDocument()
  doc.autoTitlePending = false
  doc.nodes.push({
    id: 'director-1',
    type: 'director',
    title: '导演台',
    position: { x: 0, y: 0 },
    width: 360,
    height: 260,
    ports: [{ id: 'out', direction: 'output', mediaType: 'any' }],
    metadata: {
      status: 'success',
      directorProject: {
        schema: 'optisensus.director/1',
        version: 1,
        revision: 1,
        scene: { backgroundColor: '#101b2d', groundHeight: 0, showGrid: true },
        assets: [],
        objects: [],
        cameras: [source],
        activeCameraId: camera.id,
      },
    },
  })
  const { document, node } = captureDirectorFrame(doc, {
    sourceNodeId: 'director-1',
    nodeId: 'director-shot-1',
    edgeId: 'edge-director-shot-1',
    title: '机位 1-截图.png',
    media: {
      storageKey: 'director:shot-1',
      path: 'director/shots/director-shot-1.png',
      mimeType: 'image/png',
      bytes: frame.length,
      sha256: sha256Hex(frame),
    },
    capture: { captureId: 'cap-1', projectRevision: 1, cameraId: camera.id, width, height },
  })
  Object.assign(node.metadata, {
    sourceCamera: source,
    sha256: sha256Hex(frame),
    dataUrl: 'data:image/png;base64,' + frame.toString('base64'),
  })
  return document
}

function verifyPng(archive: Buffer, expected = png) {
  const parsed = parseImportArchive(archive, { workbench: 'ic', fileName: 'director.zip' })
  assert.equal(parsed.report.ready, true, JSON.stringify(parsed.report.findings))
  const file = parsed.projects[0]!.media[0]!
  assert.equal(file.archiveMember, 'director/shots/director-shot-1.png')
  assert.equal(file.sha256, sha256Hex(expected))
  assert.deepEqual(file.data, expected)
}

test(
  'IC-005 新取景保存、重开、导出、导入后原图与来源一致，已登记版本经授权读取',
  { timeout: 120000 },
  async (t) => {
    const harness = await startCanvasApiHarness({ withPlatform: true })
    t.after(() => harness.stop())
    const { ctx, platform } = harness
    assert.ok(platform)
    const account = await createActiveAccount(ctx, 'director@example.test', '导演')
    const workspaceId = await createWorkspace(ctx, '取景', account.email)
    const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
    const group = { account, workspaceId, namespace, workbench: 'ic' as const }
    const first = await createCanvas(ctx, group, { name: '取景' })
    const saved = await saveCanvasDocument(ctx, group, {
      canvasId: first.id,
      expectedVersion: first.version,
      document: shotDocument(),
    })
    assert.deepEqual(await openCanvas(ctx, group, first.id), saved)
    const exported = await exportArchive(ctx, group, first.id)
    assert.equal(exported.status, 200, exported.text)
    verifyPng(exported.bytes)
    const imported = await importArchive(ctx, group, exported.bytes)
    const copy = imported.canvases[0]!
    assert.notEqual(copy.id, first.id)
    assert.deepEqual((await openCanvas(ctx, group, copy.id)).document, saved.document)
    const before = platform.requests.length
    const again = await exportArchive(ctx, group, copy.id)
    assert.equal(again.status, 200, again.text)
    verifyPng(again.bytes)
    assert.ok(platform.requests.slice(before).some((r) => r.pathname.endsWith('/read-grants')))
    assert.ok(platform.markPendingDelete(platform.readGrants.at(-1)!.versionId))
    const revoked = await exportArchive(ctx, group, copy.id)
    assert.equal(revoked.status, 409)
    assert.match(revoked.text, /MEDIA_VERSION_NOT_FOUND/u)
  },
)

async function exportFresh(document: CanvasDocument) {
  const time = '2026-12-27T00:00:00.000Z'
  const scope = { workspaceId: 'w', ownerNamespace: 'owner', workbench: 'ic' as const }
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: 'author' }
  const canvas: CanvasProject = {
    document,
    id: 'prj_capture',
    name: '取景',
    version: 2,
    status: 'active',
    createdAt: time,
    updatedAt: time,
    deletedAt: null,
  }
  return exportCanvasArchive(
    { scope, caller, projectId: canvas.id },
    {
      canvasStore: { open: async () => canvas },
      assetStore: { findReusableImportVersion: async () => null },
      platform: { issueReadGrant: async () => assert.fail('未登记版本不应签发授权') },
      fetchFn: async () => assert.fail('不得请求用户提供的地址'),
    },
  )
}

const invalidShots: Record<
  string,
  (doc: CanvasDocument, meta: CanvasJsonObject, media: CanvasMediaSummary) => void
> = {
  伪造资产引用: (_, m) => {
    m.assetReference = { assetId: 'other', referenceId: 'other', versionId: 'other' }
  },
  伪造来源媒体: (_, m) => {
    m.sourceStorageKey = 'image:other'
  },
  伪造来源: (_, m) => {
    m.sourceNodeId = 'other'
  },
  无来源连线: (doc) => {
    doc.edges = []
  },
  未来修订: (_, m) => {
    m.sourceDirectorRevision = 2
  },
  伪造机位: (_, m) => {
    m.cameraId = 'other'
    m.sourceCamera = { ...camera, id: 'other' }
  },
  同键冲突: (doc) => {
    const copy = structuredClone(doc.nodes[1]!)
    copy.id = 'conflict'
    copy.metadata.dataUrl = 'data:image/png;base64,AAAA'
    doc.nodes.push(copy)
  },
  任意路径: (_, __, media) => {
    media.path = 'director/shots/other.png'
  },
  其他派生类型: (_, m) => {
    m.derivedKind = 'video-frame'
  },
  普通媒体冒名: (_, m, media) => {
    m.storageKey = media.storageKey = 'image:1'
  },
  'MIME 不一致': (_, m) => {
    m.mimeType = 'image/jpeg'
  },
  媒体长度不符: (_, m, media) => {
    m.bytes = media.bytes = png.length + 1
  },
  媒体摘要不符: (_, __, media) => {
    media.sha256 = 'a'.repeat(64)
  },
  原摘要不符: (_, m, media) => {
    m.sha256 = media.sha256 = 'a'.repeat(64)
  },
  错误尺寸: (_, m) => {
    m.naturalWidth = 640
  },
  外部地址: (_, m) => {
    m.dataUrl = 'https://example.invalid/file.png'
  },
  '额外 Base64': (_, m) => {
    assert.ok(typeof m.dataUrl === 'string')
    m.dataUrl = m.dataUrl + 'AAAA'
  },
  伪造相同长度的编码: (_, m) => {
    assert.ok(typeof m.dataUrl === 'string')
    m.dataUrl = m.dataUrl.replace('iVBOR', 'iVB R')
  },
  '摘要与长度匹配但 CRC 损坏': (_, m, media) => {
    const damaged = Buffer.from(png)
    damaged[40] = 0
    m.sha256 = media.sha256 = sha256Hex(damaged)
    m.dataUrl = 'data:image/png;base64,' + damaged.toString('base64')
  },
}

for (const [name, edit] of Object.entries(invalidShots)) {
  test('IC-005 导出拒绝' + name, async () => {
    const doc = shotDocument()
    edit(doc, doc.nodes[1]!.metadata, doc.media[0]!)
    const result = await exportFresh(doc)
    assert.ok(!result.ok && result.kind === 'conflict')
    assert.equal(result.issues.length, 1)
    assert.doesNotMatch(JSON.stringify(result), /base64|example\.invalid/u)
  })
}

test('IC-005 归档保留 1908×802 取景原图，机位调整后仍可导出', async () => {
  const frame = pngFrame(1908, 802)
  const doc = shotDocument(1908, 802, '1908:802', frame)
  const original = await exportFresh(doc)
  assert.ok(original.ok)
  verifyPng(original.archive, frame)
  const project = doc.nodes[0]!.metadata.directorProject as CanvasJsonObject
  project.revision = 2
  project.cameras = [camera]
  const later = await exportFresh(doc)
  assert.ok(later.ok)
  verifyPng(later.archive, frame)
})

for (const [width, height, ratio, extra] of [
  [1907, 802, '1908:802', 0],
  [1908, 803, '1908:802', 0],
  [1908, 802, '16:9', 0],
  [1908, 802, '1908:802', 1],
] as const) {
  test(`IC-005 归档拒绝超限取景 ${width}×${height} 机位 ${ratio} 额外字节 ${extra}`, async () => {
    const result = await exportFresh(shotDocument(width, height, ratio, pngFrame(width, height, extra)))
    assert.ok(!result.ok && result.kind === 'conflict')
    assert.equal(result.issues.length, 1)
  })
}

function withBuiltin() {
  const document = shotDocument()
  const model = {
    storageKey: 'director:model:mannequin-glb',
    path: 'ic-005/models/director-mannequin-original.glb',
    mimeType: 'model/gltf-binary',
    bytes: 78716,
    sha256: '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
  }
  const { path, ...summary } = model
  const snapshot = {
    id: 'character',
    name: '角色',
    kind: 'character',
    source: 'builtin',
    version: 1,
    sha256: model.sha256,
    storageKey: model.storageKey,
  }
  const asset = { ...snapshot, ...summary, sourceRef: '/' + path }
  const project = document.nodes[0]!.metadata.directorProject as CanvasJsonObject
  project.assets = [asset]
  project.objects = [
    {
      id: 'actor',
      assetId: 'character',
      name: '角色',
      visible: true,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    },
  ]
  document.nodes[1]!.metadata.sourceAssets = [snapshot]
  document.media.unshift(model)
  return { document, asset, model, project }
}

test('IC-005 默认模型保留来源和摘要，旧机位取景导出不改变项目，拒绝伪造模型与混用存储键', async () => {
  const { document, asset, model, project } = withBuiltin()
  project.revision = 2
  project.cameras = [{ ...camera, fov: 60 }]
  const original = structuredClone(document)
  const result = await exportFresh(document)
  assert.ok(result.ok)
  assert.deepEqual(document, original)
  verifyPng(result.archive)
  const manifest = JSON.stringify(
    parseImportArchive(result.archive, { workbench: 'ic' }).projects[0]!.snapshot,
  )
  assert.ok(manifest.includes(asset.sourceRef) && manifest.includes(model.sha256))
  assert.ok(!manifest.includes(model.storageKey))
  asset.sourceRef = '/other/model.glb'
  assert.equal((await exportFresh(document)).ok, false)
  asset.sourceRef = '/' + model.path
  document.nodes[0]!.metadata.storageKey = model.storageKey
  assert.equal((await exportFresh(document)).ok, false)
})

test('IC-DIR/02 存档机位只绑本工程对象 ID，拒绝悬空、素材或其他机位', () => {
  const project = withBuiltin().project as unknown as CanvasDirectorProject
  const bind = (targetObjectId: unknown) => ({
    ...project,
    cameras: project.cameras.map((entry) => ({ ...entry, targetObjectId })),
  })
  assert.deepEqual(parseCanvasDirectorProject(bind('actor')), bind('actor'))
  for (const invalid of [null, '', 1, 'missing', 'character', 'cam_1']) {
    assert.throws(
      () => parseCanvasDirectorProject(bind(invalid)),
      (error: unknown) => error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT',
    )
  }
})
