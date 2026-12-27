import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import type { CanvasDocument, CanvasJsonObject } from '../src/canvas/index.ts'
import { createEmptyCanvasDocument, deriveTrimmedMedia } from '../src/canvas/index.ts'
import { parseImportArchive, sha256Hex } from '../src/imports/index.ts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { uploadNewAsset, type UploadedAsset } from './support/assets-http-flow.mts'
import { exportArchive, importArchive, requestArchiveImport } from './support/canvas-archive-http.mts'
import {
  canvasPath,
  createCanvas,
  openCanvas,
  saveCanvasDocument,
  type CanvasProjectView,
} from './support/canvas-http-client.mts'
import { mediaDocument, mediaEntry, trimInput } from './support/canvas-media-fixture.mts'
import { previewContext } from './support/preview-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type SyntheticGroup,
} from './support/projects-http-flow.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'

function ffmpeg(args: string[], input?: Buffer) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args, 'pipe:1'], {
    input,
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  })
}

function frame(video: Buffer, n: number) {
  return ffmpeg(
    ['-i', 'pipe:0', '-vf', 'select=eq(n\\,' + n + ')', '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe'],
    video,
  )
}

function videos() {
  const mp4 = [
    '-c:v',
    'libx264',
    '-threads',
    '1',
    '-qp',
    '0',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
  ]
  const original = ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=2', ...mp4])
  const trim = ffmpeg(
    ['-i', 'pipe:0', '-vf', 'trim=start_frame=15:end_frame=45,setpts=PTS-STARTPTS', ...mp4],
    original,
  )
  const expected = frame(original, 37)
  assert.deepEqual(frame(trim, 22), expected)
  assert.notDeepEqual(frame(original, 22), expected)
  return { original, trim, expected }
}

function referenceOf(asset: UploadedAsset) {
  return { assetId: asset.asset.id, referenceId: asset.reference.id, versionId: asset.version.versionId }
}

function mediaOf(asset: UploadedAsset, key: string) {
  return {
    storageKey: 'video:' + key,
    path: 'files/' + key + '.mp4',
    mimeType: 'video/mp4',
    sha256: asset.sha256,
    bytes: asset.bytes.length,
  }
}

function trimmedDocument(original: UploadedAsset, trim: UploadedAsset) {
  const doc = createEmptyCanvasDocument()
  const source = mediaOf(original, 'original')
  doc.media.push(source)
  doc.nodes.push({
    id: 'original',
    type: 'video',
    title: '原片',
    width: 320,
    height: 180,
    position: { x: 0, y: 0 },
    ports: [{ id: 'out', direction: 'output', mediaType: 'video' }],
    metadata: { status: 'success', storageKey: source.storageKey, assetReference: referenceOf(original) },
  })
  const result = deriveTrimmedMedia(doc, {
    sourceNodeId: 'original',
    nodeId: 'trim',
    edgeId: 'edge',
    title: '选区',
    kind: 'video',
    trim: { start: 0.5, end: 1.5 },
    duration: 2,
    fps: 30,
    media: mediaOf(trim, 'trim'),
    assetReference: referenceOf(trim),
  })
  assert.deepEqual(result.node.metadata.assetReference, referenceOf(trim))
  assert.deepEqual(result.node.metadata.sourceAssetReference, referenceOf(original))
  return result.document
}

async function registeredClips(env: ApiHttpTestEnvironment, ctx: PermissionContext, group: SyntheticGroup) {
  const project = await createNamedProject(ctx, group, '合成素材')
  const clips = videos()
  async function register(name: 'original' | 'trim', durationPts: number) {
    const asset = await uploadNewAsset(ctx, group, project, {
      name,
      fileName: name + '.mp4',
      category: 'video',
      contentType: 'video/mp4',
      purpose: 'source',
      bytes: clips[name],
    })
    assert.ok(env.simulator)
    env.simulator.setProbe(asset.version.versionId, {
      width: 320,
      height: 180,
      codedWidth: 320,
      codedHeight: 180,
      rotation: 0,
      firstPts: 0,
      durationPts,
      timeBaseNumerator: 1,
      timeBaseDenominator: 30,
      frameRateNumerator: 30,
      frameRateDenominator: 1,
      endConfirmed: true,
      hasAudio: false,
      videoCodec: 'h264',
    })
    env.simulator.setFrameFixture(asset.version.versionId, {
      bytes: frame(clips[name], 22),
      width: 320,
      height: 180,
    })
    return asset
  }
  return {
    original: await register('original', 60),
    trim: await register('trim', 30),
    expected: clips.expected,
  }
}

async function capture(ctx: PermissionContext, group: SyntheticGroup, canvas: CanvasProjectView) {
  const response = await ctx.client.request(canvasPath(group, canvas.id) + '/media/frame', {
    cookie: group.account.cookie,
    method: 'POST',
    body: { sourceNodeId: 'trim', expectedVersion: canvas.version, frame: 'current', currentTime: 0.75 },
  })
  assert.equal(response.status, 200, response.text.slice(0, 180))
  const { frame } = response.body as { frame: { frameIndex: number; sha256: string } }
  assert.equal(frame.frameIndex, 22)
  return frame.sha256
}

test('IC-003 裁后视频 ZIP 重导后，第 22 帧仍是原片第 37 帧', { timeout: 120000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({ batch: 'iclineage', label: '裁后取帧', media: true })
  t.after(() => env.stop())
  const ctx = previewContext(env)
  const group = await createSyntheticGroup(ctx, 'lineage', 'ic')
  const { original, trim, expected } = await registeredClips(env, ctx, group)
  const document = trimmedDocument(original, trim)
  const before = await createCanvas(ctx, group, { name: '对照', document })
  assert.equal(await capture(ctx, group, before), sha256Hex(expected))
  const clean = await createCanvas(ctx, group, { name: '裁后', document })
  const archive = await exportArchive(ctx, group, clean.id)
  assert.equal(archive.status, 200)
  const parsed = parseImportArchive(archive.bytes, { workbench: 'ic', fileName: 'lineage.zip' })
  for (const asset of [original, trim])
    assert.deepEqual(parsed.projects[0]!.media.find((m) => m.sha256 === asset.sha256)?.data, asset.bytes)
  const imported = await importArchive(ctx, group, archive.bytes)
  const copy = await openCanvas(ctx, group, imported.canvases[0]!.id)
  t.diagnostic('source22=' + sha256Hex(frame(original.bytes, 22)) + ' source37=' + sha256Hex(expected))
  assert.equal(await capture(ctx, group, copy), sha256Hex(expected))
  const meta = copy.document.nodes.find((n) => n.id === 'trim')!.metadata
  assert.equal((meta.assetReference as CanvasJsonObject).versionId, trim.version.versionId)
  assert.deepEqual(
    meta.sourceAssetReference,
    copy.document.nodes.find((n) => n.id === 'original')!.metadata.assetReference,
  )
  await t.test('重映射前拒绝同一存储键上冲突的显式版本', async () => {
    const duplicate = structuredClone(document)
    const alias = structuredClone(duplicate.nodes[1]!)
    alias.id = 'alias'
    alias.metadata.assetReference = referenceOf(original)
    duplicate.nodes.push(alias)
    const canvas = await createCanvas(ctx, group, { name: '冲突', document: duplicate })
    const zip = await exportArchive(ctx, group, canvas.id)
    assert.equal(zip.status, 200)
    const before = env.platform.requests.length
    const conflict = await requestArchiveImport(ctx, group, zip.bytes)
    assert.equal(conflict.status, 400)
    assert.equal(env.platform.requests.length, before)
  })
  await t.test('错配与伪造不能触发取帧', async () => {
    const before = env.platform.readGrants.length
    await rejectSpoofs(ctx, group, copy)
    assert.equal(env.platform.readGrants.length, before)
  })
  await t.test('原版无显式引用只允许本画布登记的版本', async () => {
    const plain = createEmptyCanvasDocument()
    plain.nodes.push(structuredClone(document.nodes[0]!))
    plain.media.push(document.media[0]!)
    delete plain.nodes[0]!.metadata.assetReference
    const legacy = await createCanvas(ctx, group, { name: '原版', document: plain })
    const zipped = await exportArchive(ctx, group, legacy.id)
    const imported = await importArchive(ctx, group, zipped.bytes)
    const saved = await openCanvas(ctx, group, imported.canvases[0]!.id)
    assert.equal(saved.document.nodes[0]!.metadata.assetReference, undefined)
    await authorizedOriginal(env, group, saved, clean, copy)
  })
})

const { connectAssetStore } = (await import(
  new URL('../dist/asset-store.js', import.meta.url).href
)) as typeof import('../src/asset-store.ts')
const { resolveFrameSource } = (await import(
  new URL('../dist/canvas-frame-request.js', import.meta.url).href
)) as typeof import('../src/canvas-frame-request.ts')

async function rejectUnauthorized(
  request: Parameters<typeof resolveFrameSource>[0] & { canvasId: string },
  assetId: string,
) {
  const invalid = { code: 'CANVAS_FRAME_SOURCE_INVALID' }
  await assert.rejects(resolveFrameSource({ ...request, canvasId: 'prj_other' }), invalid)
  await assert.rejects(resolveFrameSource({ ...request, workspaceId: 'other' }), invalid)
  await assert.rejects(resolveFrameSource({ ...request, ownerNamespace: 'other' }), invalid)
  const document = structuredClone(request.document)
  const alias = structuredClone(document.nodes[0]!)
  alias.id = 'derived'
  alias.metadata = {
    storageKey: 'video:another',
    sourceStorageKey: 'video:original',
    sourceAssetReference: { assetId: 'forged' },
  }
  document.nodes.push(alias)
  await assert.rejects(resolveFrameSource({ ...request, document }), invalid)
  document.nodes.pop()
  document.nodes.find((n) => n.id === 'original')!.metadata.assetReference = { assetId: 'forged' }
  await assert.rejects(resolveFrameSource({ ...request, document }), invalid)
  const { workspaceId, ownerNamespace, canvasId: projectId, assetStore } = request
  const ref = await assetStore.referenceFor(projectId, assetId, workspaceId, ownerNamespace)
  assert.ok(ref)
  await assetStore.releaseReference({
    workspaceId,
    ownerNamespace,
    projectId,
    assetId,
    referenceId: ref.id,
    outboxId: 'obx_lineage',
  })
  await assert.rejects(resolveFrameSource(request), invalid)
}

async function authorizedOriginal(
  env: ApiHttpTestEnvironment,
  group: SyntheticGroup,
  copy: CanvasProjectView,
  direct: CanvasProjectView,
  imported: CanvasProjectView,
) {
  const assetStore = await connectAssetStore(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  const request = {
    canvasId: copy.id,
    document: copy.document,
    sourceNodeId: 'original',
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    assetStore,
  }
  try {
    for (const canvas of [direct, imported]) {
      const resolved = await resolveFrameSource({
        ...request,
        canvasId: canvas.id,
        document: canvas.document,
        sourceNodeId: 'trim',
      })
      assert.equal(
        resolved.link.sha256,
        canvas.document.media.find((m) => m.storageKey === 'video:trim')!.sha256,
      )
    }
    const result = await resolveFrameSource(request)
    assert.equal(
      result.link.sha256,
      copy.document.media.find((m) => m.storageKey === 'video:original')?.sha256,
    )
    await rejectUnauthorized(request, result.asset.id)
  } finally {
    await assetStore.disconnect()
  }
}

async function rejectSpoofs(ctx: PermissionContext, group: SyntheticGroup, copy: CanvasProjectView) {
  const edits: Record<string, (doc: CanvasDocument, meta: CanvasJsonObject, ref: CanvasJsonObject) => void> =
    {
      引用原片: (doc, m) => {
        m.assetReference = doc.nodes[0]!.metadata.assetReference!
      },
      引用编号冲突: (doc, m, ref) => {
        const alias = structuredClone(doc.nodes[1]!)
        alias.id = 'alias'
        alias.metadata.assetReference = { ...ref, referenceId: 'foreign' }
        doc.nodes.push(alias)
      },
      错摘要: (doc) => {
        doc.media.find((row) => row.storageKey === 'video:trim')!.sha256 = '1'.repeat(64)
      },
      缺摘要: (doc) => {
        delete doc.media.find((row) => row.storageKey === 'video:trim')!.sha256
      },
      错长度: (doc, m) => {
        m.bytes = ++doc.media.find((row) => row.storageKey === 'video:trim')!.bytes
      },
      冒充视频: (_, m) => {
        m.mimeType = 'video/webm'
      },
      错误节点摘要: (_, m) => {
        m.sha256 = 'a'.repeat(64)
      },
      错链接: (_, __, ref) => {
        ref.versionLinkId = 'link_other'
      },
      错误引用: (_, __, ref) => {
        ref.referenceId = 'ref_other'
      },
      伪造来源: (_, m) => {
        m.sourceAssetReference = m.assetReference!
      },
      同键冲突: (doc) => {
        doc.nodes[0]!.metadata.storageKey = 'video:trim'
      },
    }
  let canvas = await openCanvas(ctx, group, copy.id)
  for (const [label, edit] of Object.entries(edits)) {
    const document = structuredClone(copy.document)
    const meta = document.nodes.find((n) => n.id === 'trim')!.metadata
    edit(document, meta, meta.assetReference as CanvasJsonObject)
    canvas = await saveCanvasDocument(ctx, group, {
      canvasId: copy.id,
      expectedVersion: canvas.version,
      document,
    })
    const result = await ctx.client.request(canvasPath(group, canvas.id) + '/media/frame', {
      cookie: group.account.cookie,
      method: 'POST',
      body: { sourceNodeId: 'trim', expectedVersion: canvas.version, frame: 'current', currentTime: 0.75 },
    })
    assert.equal(result.status, 422, label)
    assert.equal((result.body as { code: string }).code, 'CANVAS_FRAME_SOURCE_INVALID')
    assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
  }
}

test('IC-003 VFR 保留半开毫秒范围，不按名义帧率推算帧号，CFR 仍须明确帧率', () => {
  const doc = mediaDocument()
  const input = trimInput({
    kind: 'video',
    sourceNodeId: 'video-1',
    trim: { start: 0.501, end: 1.527 },
    media: mediaEntry('video:cut', 'files/vfr.mp4', 'video/mp4', 2048, '8'),
  })
  for (const vfr of [{ vfr: true }, { vfr: true, fps: 30 }]) {
    const result = deriveTrimmedMedia(doc, { ...input, ...vfr })
    assert.equal(result.node.metadata.frameRange, undefined)
    assert.deepEqual(result.node.metadata.trim, { start: 0.501, end: 1.527 })
    assert.deepEqual(result.node.metadata.trimMs, { startMs: 501, endMs: 1527 })
    assert.equal(result.node.metadata.durationMs, 1026)
  }
  assert.throws(() => deriveTrimmedMedia(doc, { ...input, vfr: false }), /必须提供帧率/u)
})
