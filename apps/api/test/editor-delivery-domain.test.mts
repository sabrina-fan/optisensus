import { verifyLayerVideo, verifyLayerPackage } from './support/editor-layer-video.mts'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveTools } from '../src/render/engine-support.ts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { EditorDeliveryError } from '../src/editor-delivery/errors.ts'
import { buildProjectPackage } from '../src/editor-delivery/package.ts'
import { parseEmptyBody, parseHandoffBody } from '../src/editor-delivery/policy.ts'
import { buildRenderArgs } from '../src/editor-delivery/render-plan.ts'
import { buildSubtitleSrt, srtTimestamp } from '../src/editor-delivery/srt.ts'
import { buildProjectZip, readProjectZip, safeZipName } from '../src/editor-delivery/zip.ts'
import type { EditorAssetRef, EditorSnapshot } from '../src/editor/types.ts'

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function videoAsset(bytes: Buffer, overrides: Partial<EditorAssetRef> = {}): EditorAssetRef {
  return {
    assetId: 'ast_source',
    versionId: 'av_source_1',
    name: '合成源成片',
    kind: 'video',
    contentType: 'video/mp4',
    fileName: 'source.mp4',
    sha256: hash(bytes),
    byteSize: bytes.length,
    ...overrides,
  }
}

function imageAsset(bytes: Buffer, overrides: Partial<EditorAssetRef> = {}): EditorAssetRef {
  return {
    assetId: 'ast_image',
    versionId: 'av_image_1',
    name: '合成替换图',
    kind: 'image',
    contentType: 'image/png',
    fileName: 'replacement.png',
    sha256: hash(bytes),
    byteSize: bytes.length,
    ...overrides,
  }
}

function snapshotOf(source: EditorAssetRef, image: EditorAssetRef): EditorSnapshot {
  return {
    formatVersion: 1,
    source: {
      nodeId: 'video-main',
      asset: source,
      width: 320,
      height: 568,
      fps: 24,
      frameCount: 48,
    },
    audio: {
      trackId: 'audio-original',
      source: 'original',
      assetId: source.assetId,
      versionId: source.versionId,
      fileName: source.fileName,
      preserved: true,
    },
    replacements: [{ nodeId: 'video-main', instance: 'main', fromFrame: 12, toFrame: 24, asset: image }],
    subtitles: [
      { id: 'sub_1', fromFrame: 0, toFrame: 12, text: '第一句字幕' },
      { id: 'sub_2', fromFrame: 24, toFrame: 36, text: '第二句字幕' },
    ],
  }
}

function assertDeliveryCode(code: string, run: () => unknown): void {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof EditorDeliveryError)
    assert.equal(error.code, code)
    return
  }
  assert.fail(`应抛出 ${code}`)
}

function validHandoff(): Record<string, unknown> {
  return {
    sourceKind: 'auto-edit',
    sourceId: 'auto-task-1',
    sourceVersion: 1,
    sourceTitle: '自动剪辑任务',
    sourceAsset: { assetId: 'ast_source', versionId: 'av_source_1' },
    width: 320,
    height: 568,
    fps: 24,
    frameCount: 48,
    subtitles: [{ fromFrame: 0, toFrame: 12, text: '开场字幕' }],
  }
}

test('SRT 时间戳与多字幕输出稳定，空字幕输出非空文件', () => {
  assert.equal(srtTimestamp(0, 24), '00:00:00,000')
  assert.equal(srtTimestamp(12, 24), '00:00:00,500')
  assert.equal(srtTimestamp(24, 24), '00:00:01,000')
  assert.equal(srtTimestamp(16, 30), '00:00:00,533')
  assert.equal(srtTimestamp(3600 * 30, 30), '01:00:00,000')
  const source = videoAsset(Buffer.from('video'))
  const image = imageAsset(Buffer.from('image'))
  const srt = buildSubtitleSrt(snapshotOf(source, image)).toString('utf8')
  assert.equal(
    srt,
    '1\n00:00:00,000 --> 00:00:00,500\n第一句字幕\n\n2\n00:00:01,000 --> 00:00:01,500\n第二句字幕\n',
  )
  const empty = buildSubtitleSrt({ ...snapshotOf(source, image), subtitles: [] })
  assert.equal(empty.toString('utf8'), '\n')
})

test('交接请求严格校验自动剪辑与图书草稿字段并拒绝身份字段篡改', () => {
  const auto = parseHandoffBody(validHandoff())
  assert.equal(auto.sourceKind, 'auto-edit')
  assert.equal(auto.bookId, undefined)
  assert.equal(auto.subtitles.length, 1)
  const bookBody = { ...validHandoff(), sourceKind: 'book-draft', bookId: 'book_1' }
  const book = parseHandoffBody(bookBody)
  assert.equal(book.sourceKind, 'book-draft')
  assert.equal(book.bookId, 'book_1')
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () =>
    parseHandoffBody({ ...validHandoff(), workspaceId: 'ws_other' }),
  )
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () =>
    parseHandoffBody({ ...validHandoff(), sourceKind: 'book-draft' }),
  )
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () =>
    parseHandoffBody({ ...bookBody, sourceKind: 'auto-edit' }),
  )
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () =>
    parseHandoffBody({ ...validHandoff(), sourceVersion: 0 }),
  )
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () =>
    parseHandoffBody({ ...validHandoff(), sourceTitle: '带\n换行' }),
  )
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () =>
    parseHandoffBody({ ...validHandoff(), subtitles: [{ fromFrame: 0, toFrame: 1, text: 'a', extra: 1 }] }),
  )
  parseEmptyBody(undefined)
  parseEmptyBody({})
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () => parseEmptyBody({ a: 1 }))
  assertDeliveryCode('DELIVERY_INVALID_INPUT', () => parseEmptyBody(null))
})

test('工程 ZIP 名称过滤日志、临时文件、凭据本机路径并保持读回一致', () => {
  for (const name of [
    'project/project.json',
    'project/captions.srt',
    'project/assets/source/source.mp4',
    'project/assets/replacements/replacement-1-frame.png',
  ]) {
    assert.equal(safeZipName(name), true, `${name} 应允许`)
  }
  for (const name of [
    '/Users/tester/project/render.log',
    'C:\\Users\\render.log',
    'project/render.log',
    'project/tmp/a.log',
    'project/.tmp',
    'project/credentials.json',
    'project/client-secret.txt',
    '../project.json',
    'project//file',
    'project/./file',
    'project/a\\b',
  ]) {
    assert.equal(safeZipName(name), false, `${name} 应拒绝`)
  }
  const zip = buildProjectZip([
    { name: 'project/project.json', data: Buffer.from('{"ok":true}\n'), compress: true },
    {
      name: 'project/captions.srt',
      data: Buffer.from('1\n00:00:00,000 --> 00:00:01,000\n你好\n'),
      compress: true,
    },
    { name: 'project/assets/source/source.bin', data: Buffer.from([0, 1, 2, 3, 255]), compress: false },
  ])
  const members = readProjectZip(zip)
  assert.deepEqual(
    [...members.keys()],
    ['project/project.json', 'project/captions.srt', 'project/assets/source/source.bin'],
  )
  assert.equal(members.get('project/project.json')?.toString('utf8'), '{"ok":true}\n')
  assert.deepEqual(members.get('project/assets/source/source.bin'), Buffer.from([0, 1, 2, 3, 255]))
  assert.throws(() =>
    buildProjectZip([
      { name: 'project/a.txt', data: Buffer.from('a'), compress: true },
      { name: 'project/a.txt', data: Buffer.from('b'), compress: true },
    ]),
  )
  assert.throws(() => buildProjectZip([]))
  assert.throws(() =>
    buildProjectZip([{ name: 'project/render.log', data: Buffer.from('x'), compress: false }]),
  )
})

function verifyPackageManifest(input: {
  snapshot: EditorSnapshot
  sourceBytes: Buffer
  imageBytes: Buffer
  sourceTask: {
    kind: 'book-draft'
    id: string
    version: number
    title: string
    book: { bookId: string; title: string; version: number; pageCount: number; coverPage: number }
  }
}): Map<string, Buffer> {
  const source = videoAsset(input.sourceBytes)
  const image = imageAsset(input.imageBytes)
  const assets = new Map([
    [`${source.assetId}\u0000${source.versionId}`, input.sourceBytes],
    [`${image.assetId}\u0000${image.versionId}`, input.imageBytes],
  ])
  const zip = buildProjectPackage({
    snapshot: input.snapshot,
    metadata: {
      exportId: 'exp_domain',
      revision: 3,
      exportedAt: '2026-12-24T00:00:00.000Z',
      sourceTask: input.sourceTask,
    },
    assets,
  })
  const members = readProjectZip(zip)
  const manifestText = members.get('project/project.json')?.toString('utf8') ?? ''
  const manifest = JSON.parse(manifestText) as {
    format: string
    formatVersion: number
    editable: boolean
    project: { revision: number; exportId: string }
    sourceTask: unknown
    snapshot: { source: { asset: { relativePath: string } }; audio: { relativePath: string } }
    assets: { relativePath: string; sha256: string; byteSize: number }[]
  }
  assert.equal(manifest.format, 'optisensus.editor-project')
  assert.equal(manifest.formatVersion, 1)
  assert.equal(manifest.editable, true)
  assert.equal(manifest.project.revision, 3)
  assert.equal(manifest.project.exportId, 'exp_domain')
  assert.deepEqual(manifest.sourceTask, input.sourceTask)
  assert.equal(manifest.snapshot.source.asset.relativePath, 'assets/source/source.mp4')
  assert.equal(manifest.snapshot.audio.relativePath, 'assets/source/source.mp4')
  assertPackageAssets(manifest.assets, members)
  assert.deepEqual(members.get('project/assets/source/source.mp4'), input.sourceBytes)
  assert.deepEqual(members.get('project/assets/source/source.mp4'), input.sourceBytes)
  assert.deepEqual(members.get('project/assets/replacements/replacement-1-replacement.png'), input.imageBytes)
  assertCaptions(members)
  return members
}

function assertPackageAssets(
  assets: { relativePath: string; sha256: string; byteSize: number }[],
  members: Map<string, Buffer>,
): void {
  assert.equal(assets.length, 2)
  for (const asset of assets) {
    const member = members.get(`project/${asset.relativePath}`)
    assert.ok(member)
    assert.equal(hash(member), asset.sha256)
    assert.equal(member.length, asset.byteSize)
  }
}

function assertCaptions(members: Map<string, Buffer>): void {
  assert.equal(
    members.get('project/captions.srt')?.toString('utf8'),
    '1\n00:00:00,000 --> 00:00:00,500\n第一句字幕\n\n2\n00:00:01,000 --> 00:00:01,500\n第二句字幕\n',
  )
}

test('可编辑工程包包含相对路径、素材引用、字幕与来源任务并拒绝被篡改素材', () => {
  const sourceBytes = Buffer.from('synthetic-source-video-bytes')
  const imageBytes = Buffer.from('synthetic-replacement-image-bytes')
  const source = videoAsset(sourceBytes)
  const image = imageAsset(imageBytes)
  const snapshot = snapshotOf(source, image)
  const sourceTask = {
    kind: 'book-draft' as const,
    id: 'draft-1',
    version: 2,
    title: '图书草稿任务',
    book: { bookId: 'book_1', title: '样书', version: 2, pageCount: 6, coverPage: 1 },
  }
  const members = verifyPackageManifest({ snapshot, sourceBytes, imageBytes, sourceTask })
  assert.ok(members.size > 0)
  assert.throws(() =>
    buildProjectPackage({
      snapshot,
      metadata: { exportId: 'exp_bad', revision: 1, exportedAt: '2026-12-24T00:00:00.000Z' },
      assets: new Map([[`${source.assetId}\u0000${source.versionId}`, Buffer.from('tampered')]]),
    }),
  )
  assert.throws(() =>
    buildProjectPackage({
      snapshot,
      metadata: { exportId: 'exp_bad', revision: 1, exportedAt: '2026-12-24T00:00:00.000Z' },
      assets: new Map(),
    }),
  )
})

test('渲染计划覆盖源片循环、替换窗叠加、原音轨与无音轨场景', () => {
  const source = videoAsset(Buffer.from('video'))
  const image = imageAsset(Buffer.from('image'))
  const snapshot = snapshotOf(source, image)
  const args = buildRenderArgs({
    snapshot,
    sourcePath: '/work/source.mp4',
    replacementPaths: ['/work/replacement.png'],
    hasAudio: true,
    outputPath: '/work/output.mp4',
  })
  assert.ok(args.includes('-stream_loop'))
  assert.ok(args.includes('-loop'))
  const filter = args[args.indexOf('-filter_complex') + 1] ?? ''
  assert.match(filter, /overlay=0:0:enable='gte\(n,12\)\*lt\(n,24\)'/u)
  assert.match(filter, /\[0:a\]aresample=48000/u)
  assert.equal(args[args.indexOf('-frames:v') + 1], '48')
  assert.equal(args[args.indexOf('-c:v') + 1], 'libx264')
  assert.equal(args[args.indexOf('-pix_fmt') + 1], 'yuv420p')
  const silent = buildRenderArgs({
    snapshot: { ...snapshot, replacements: [] },
    sourcePath: '/work/source.mp4',
    replacementPaths: [],
    hasAudio: false,
    outputPath: '/work/silent.mp4',
  })
  const silentFilter = silent[silent.indexOf('-filter_complex') + 1] ?? ''
  assert.match(silentFilter, /anullsrc=channel_layout=stereo/u)
  assert.ok(!silentFilter.includes('[0:a]'))
})

test('30fps 定时插图编码后逐帧符合半开区间，含 1 秒和 1.25 秒起点', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'editor-overlay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sourcePath = join(dir, 'source.mp4')
  const imagePath = join(dir, 'image.png')
  const outputPath = join(dir, 'output.mp4')
  const ffmpeg = (args: string[]) =>
    execFileSync(resolveTools(undefined).ffmpegPath, ['-v', 'error', ...args], { timeout: 20000 })
  ffmpeg(['-f', 'lavfi', '-i', 'color=black:s=64x64:r=30:d=5', sourcePath])
  ffmpeg(['-f', 'lavfi', '-i', 'color=white:s=64x64', '-frames:v', '1', imagePath])
  const image = imageAsset(Buffer.from('image'))
  const base = snapshotOf(videoAsset(Buffer.from('video')), image)
  for (const fromFrame of [30, 38]) {
    const snapshot = {
      ...base,
      source: { ...base.source, width: 64, height: 64, fps: 30, frameCount: 150 },
      replacements: [
        { nodeId: 'video-main', instance: 'main', fromFrame, toFrame: fromFrame + 60, asset: image },
      ],
    }
    ffmpeg(
      buildRenderArgs({ snapshot, sourcePath, replacementPaths: [imagePath], hasAudio: false, outputPath }),
    )
    const pixels = ffmpeg([
      '-i',
      outputPath,
      '-vf',
      'scale=1:1',
      '-fps_mode',
      'passthrough',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ])
    assert.equal(pixels.length, 150)
    const visible = Array.from(pixels).flatMap((value, frame) => (value > 127 ? [frame] : []))
    assert.deepEqual(
      visible,
      Array.from({ length: 60 }, (_, i) => fromFrame + i),
    )
  }
})

test('CY-LAYER-REPLACE 解码验证同帧三层、焦点、非零入点循环和停留、还原、原声', (t) => {
  verifyLayerVideo(t, snapshotOf(videoAsset(Buffer.from('video')), imageAsset(Buffer.from('image'))))
})

test('CY-LAYER-REPLACE 工程包保留图层目录、同帧身份和焦点', () => {
  const sourceBytes = Buffer.from('video')
  const imageBytes = Buffer.from('image')
  const base = snapshotOf(videoAsset(sourceBytes), imageAsset(imageBytes))
  verifyLayerPackage(base, sourceBytes, imageBytes)
})
