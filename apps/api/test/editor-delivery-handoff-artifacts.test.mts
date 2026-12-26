import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { buildProjectPackage } from '../src/editor-delivery/package.ts'
import { buildSubtitleSrt, srtTimestamp } from '../src/editor-delivery/srt.ts'
import { readProjectZip, safeZipName } from '../src/editor-delivery/zip.ts'
import type { EditorAssetRef, EditorSnapshot } from '../src/editor/types.ts'

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function asset(
  bytes: Buffer,
  overrides: Partial<EditorAssetRef> & Pick<EditorAssetRef, 'assetId' | 'kind' | 'fileName'>,
): EditorAssetRef {
  return {
    versionId: `${overrides.assetId}_v1`,
    name: '合成素材',
    contentType: overrides.kind === 'image' ? 'image/png' : 'video/mp4',
    sha256: hash(bytes),
    byteSize: bytes.length,
    ...overrides,
  }
}

function snapshot(input: {
  source: EditorAssetRef
  replacements?: EditorSnapshot['replacements']
  subtitles?: EditorSnapshot['subtitles']
  fps?: number
  frameCount?: number
}): EditorSnapshot {
  return {
    formatVersion: 1,
    source: {
      nodeId: 'video-main',
      asset: input.source,
      width: 320,
      height: 568,
      fps: input.fps ?? 24,
      frameCount: input.frameCount ?? 48,
    },
    audio: {
      trackId: 'audio-original',
      source: 'original',
      assetId: input.source.assetId,
      versionId: input.source.versionId,
      fileName: input.source.fileName,
      preserved: true,
    },
    replacements: input.replacements ?? [],
    subtitles: input.subtitles ?? [],
  }
}

test('超过 99 小时的字幕时间保持连续，99 小时以内的时间不变', () => {
  assert.equal(srtTimestamp(99 * 3600, 1), '99:00:00,000')
  assert.equal(srtTimestamp(99 * 3600 + 30 * 60, 1), '99:30:00,000')
  assert.equal(srtTimestamp(100 * 3600, 1), '100:00:00,000')
  assert.equal(srtTimestamp(3600 * 30, 30), '01:00:00,000')
  const source = asset(Buffer.from('video'), { assetId: 'ast_long', kind: 'video', fileName: 'source.mp4' })
  const srt = buildSubtitleSrt(
    snapshot({
      source,
      fps: 1,
      frameCount: 400_000,
      subtitles: [{ id: 'sub_long', fromFrame: 99 * 3600, toFrame: 100 * 3600, text: '跨过九十九小时' }],
    }),
  ).toString('utf8')
  assert.equal(srt, '1\n99:00:00,000 --> 100:00:00,000\n跨过九十九小时\n')
})

test('工程包移除本机路径并替换无效文件名，保留普通名称和字幕原文', () => {
  const sourceBytes = Buffer.from('synthetic-source-video')
  const tmpBytes = Buffer.from('synthetic-tmp-image')
  const credentialBytes = Buffer.from('synthetic-credential-image')
  const dialogue = '对白提到 /Users/editor/Movies，不是文件名'
  const source = asset(sourceBytes, {
    assetId: 'ast_secret',
    kind: 'video',
    fileName: '/Users/editor/Movies/secret-take.mp4',
    name: '/Users/editor/Movies/secret-take.mp4',
  })
  const tmpImage = asset(tmpBytes, {
    assetId: 'ast_tmp',
    kind: 'image',
    fileName: 'notes.tmp',
    name: '普通替换',
  })
  const credentialImage = asset(credentialBytes, {
    assetId: 'ast_credential',
    kind: 'image',
    fileName: 'C:\\Users\\editor\\client-credential.png',
    name: 'A/B 对比',
  })
  const packaged = snapshot({
    source,
    replacements: [
      { nodeId: 'video-main', instance: 'main', fromFrame: 0, toFrame: 12, asset: tmpImage },
      { nodeId: 'video-main', instance: 'alt', fromFrame: 12, toFrame: 24, asset: credentialImage },
    ],
    subtitles: [{ id: 'sub_1', fromFrame: 0, toFrame: 12, text: dialogue }],
  })
  const members = packageMembers(
    packaged,
    [sourceBytes, tmpBytes, credentialBytes],
    [source, tmpImage, credentialImage],
  )
  const manifest = manifestOf(members)
  assert.equal(manifest.snapshot.source.asset.fileName, 'video.mp4')
  assert.equal(manifest.snapshot.source.asset.name, 'video.mp4')
  assert.equal(manifest.snapshot.audio.fileName, 'video.mp4')
  assert.equal(manifest.snapshot.audio.relativePath, 'assets/source/video.mp4')
  assert.equal(manifest.snapshot.replacements[0]?.asset.fileName, 'image.png')
  assert.equal(manifest.snapshot.replacements[0]?.asset.name, '普通替换')
  assert.equal(manifest.snapshot.replacements[1]?.asset.fileName, 'image.png')
  assert.equal(manifest.snapshot.replacements[1]?.asset.name, 'A/B 对比')
  assert.equal(manifest.snapshot.subtitles[0]?.text, dialogue)
  assert.match(
    members.get('project/captions.srt')?.toString('utf8') ?? '',
    /对白提到 \/Users\/editor\/Movies/,
  )
  assert.deepEqual(members.get('project/assets/source/video.mp4'), sourceBytes)
  assert.deepEqual(members.get('project/assets/replacements/replacement-1-image.png'), tmpBytes)
  assert.deepEqual(members.get('project/assets/replacements/replacement-2-image.png'), credentialBytes)
  assertPortablePackage(members, [source, tmpImage, credentialImage])
})

test('源文件名为日志路径时使用便携名称并保留展示名', () => {
  const logBytes = Buffer.from('synthetic-render-log-renamed')
  const logSource = asset(logBytes, {
    assetId: 'ast_log',
    kind: 'video',
    fileName: '/tmp/render.log',
    name: '合成源成片',
  })
  const logMembers = packageMembers(snapshot({ source: logSource }), [logBytes], [logSource])
  const logManifest = manifestOf(logMembers)
  assert.equal(logManifest.snapshot.source.asset.fileName, 'video.mp4')
  assert.equal(logManifest.snapshot.source.asset.name, '合成源成片')
  assert.equal(logManifest.snapshot.audio.fileName, 'video.mp4')
  assert.equal(logMembers.get('project/project.json')?.toString('utf8').includes('render.log'), false)
  assert.equal(logMembers.get('project/project.json')?.toString('utf8').includes('/tmp/'), false)
  assert.deepEqual(logMembers.get('project/assets/source/video.mp4'), logBytes)
})

test('导出保留普通素材名，清除素材的本机目录', () => {
  const plainBytes = Buffer.from('plain-source')
  const plainImageBytes = Buffer.from('plain-image')
  const plainSource = asset(plainBytes, {
    assetId: 'ast_plain',
    kind: 'video',
    fileName: '/opt/homebrew/var/media/take.mp4',
    name: '合成源成片',
  })
  const plainImage = asset(plainImageBytes, {
    assetId: 'ast_plain_image',
    kind: 'image',
    fileName: 'replacement.png',
    name: '合成替换图',
  })
  const plainMembers = packageMembers(
    snapshot({
      source: plainSource,
      replacements: [
        { nodeId: 'video-main', instance: 'main', fromFrame: 0, toFrame: 12, asset: plainImage },
      ],
    }),
    [plainBytes, plainImageBytes],
    [plainSource, plainImage],
  )
  const plainManifest = manifestOf(plainMembers)
  assert.equal(plainManifest.snapshot.source.asset.fileName, 'take.mp4')
  assert.equal(plainManifest.snapshot.source.asset.name, '合成源成片')
  assert.equal(plainManifest.snapshot.audio.fileName, 'take.mp4')
  assert.equal(plainManifest.snapshot.audio.relativePath, 'assets/source/take.mp4')
  assert.equal(plainManifest.snapshot.replacements[0]?.asset.fileName, 'replacement.png')
  assert.equal(plainManifest.snapshot.replacements[0]?.asset.name, '合成替换图')
  assert.equal(plainMembers.get('project/project.json')?.toString('utf8').includes('/opt/homebrew'), false)
  assert.deepEqual(plainMembers.get('project/assets/source/take.mp4'), plainBytes)
  assert.deepEqual(
    plainMembers.get('project/assets/replacements/replacement-1-replacement.png'),
    plainImageBytes,
  )
})

type PackagedManifest = {
  snapshot: {
    source: { asset: { fileName: string; name: string; assetId: string; versionId: string } }
    audio: { fileName: string; relativePath: string }
    replacements: { asset: { fileName: string; name: string } }[]
    subtitles: { text: string }[]
  }
  assets: {
    assetId: string
    versionId: string
    fileName: string
    sha256: string
    byteSize: number
    relativePath: string
  }[]
}

function packageMembers(shot: EditorSnapshot, blobs: Buffer[], refs: EditorAssetRef[]): Map<string, Buffer> {
  const assets = new Map(refs.map((ref, index) => [`${ref.assetId}\u0000${ref.versionId}`, blobs[index]!]))
  const zip = buildProjectPackage({
    snapshot: shot,
    metadata: { exportId: 'exp_handoff', revision: 2, exportedAt: '2026-12-26T00:00:00.000Z' },
    assets,
  })
  return readProjectZip(zip)
}

function manifestOf(members: Map<string, Buffer>): PackagedManifest {
  return JSON.parse(members.get('project/project.json')?.toString('utf8') ?? '{}') as PackagedManifest
}

function assertPortablePackage(
  members: Map<string, Buffer>,
  expected: { assetId: string; versionId: string; sha256: string; byteSize: number }[],
): void {
  for (const name of members.keys()) {
    assert.equal(safeZipName(name), true, name)
    assert.equal(name.includes('\\'), false, name)
  }
  const manifest = manifestOf(members)
  assert.deepEqual(
    manifest.assets.map((item) => ({
      assetId: item.assetId,
      versionId: item.versionId,
      sha256: item.sha256,
      byteSize: item.byteSize,
    })),
    expected.map(({ assetId, versionId, sha256, byteSize }) => ({ assetId, versionId, sha256, byteSize })),
  )
  for (const item of manifest.assets) {
    assert.equal(item.fileName.includes('/'), false, item.fileName)
    assert.equal(item.fileName.includes('\\'), false, item.fileName)
    assert.equal(item.relativePath.startsWith('assets/'), true, item.relativePath)
    const bytes = members.get(`project/${item.relativePath}`)
    assert.ok(bytes)
    assert.equal(hash(bytes), item.sha256)
  }
}
