import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImportArchive } from '../src/imports/index.ts'
import {
  cyArchive,
  cyData,
  icArchive,
  icAssetBundleArchive,
  icImageBytes,
  icManifest,
  icSymlinkArchive,
  icTraversalArchive,
  icVideoBytes,
  jmArchive,
  jmTask,
  sha256Hex,
  unsupportedArchive,
  IC_IMAGE_PATH,
  IC_VIDEO_PATH,
} from './support/imports-archive-fixtures.mts'
import { buildZip, symlinkEntry } from './support/imports-zip-builder.mts'

function parse(bytes: Buffer, workbench: 'ic' | 'cy' | 'jm', extra: Record<string, unknown> = {}) {
  return parseImportArchive(bytes, { workbench, fileName: `${workbench}.zip`, ...extra })
}

function findingCodes(draft: ReturnType<typeof parseImportArchive>): string[] {
  return draft.report.findings.map((finding) => finding.code)
}

function snapshotText(draft: ReturnType<typeof parseImportArchive>): string {
  return JSON.stringify(draft.projects.map((project) => project.snapshot))
}

test('InfiniteCanvas 合法归档可预检，报告包含格式、引用、预计写入与账号数据剥离', () => {
  const icBytes = icArchive()
  const original = Buffer.from(icBytes)
  const ic = parse(icBytes, 'ic')
  assert.equal(ic.report.ready, true)
  assert.equal(ic.report.format.kind, 'infinite-canvas')
  assert.equal(ic.report.format.version, 3)
  assert.equal(ic.report.format.workbench, 'ic')
  assert.equal(ic.report.references.length, 2)
  assert.deepEqual(ic.report.missingMedia, [])
  assert.equal(ic.projects[0]?.sourceId, 'ic-project-1')
  assert.equal(ic.projects[0]?.sourceVersion, '2026-12-23T04:55:05.536Z')
  assert.deepEqual(ic.projects[0]?.media.map((media) => media.archiveMember).sort(), [
    IC_IMAGE_PATH,
    IC_VIDEO_PATH,
  ])
  assert.equal(ic.report.expectedWrites.projects, 1)
  assert.equal(ic.report.expectedWrites.importRecords, 1)
  assert.equal(ic.report.expectedWrites.assetRecords, 2)
  assert.equal(ic.report.expectedWrites.assetVersions, 2)
  assert.equal(ic.report.expectedWrites.assetReferences, 2)
  assert.equal(ic.report.expectedWrites.uploads, 2)
  assert.equal(ic.report.expectedWrites.holds, 4)
  assert.ok(
    ic.report.accountData.entries.some(
      (entry) => entry.key === 'codexThreadId' && entry.action === 'removed',
    ),
  )
  assert.ok(!snapshotText(ic).includes('local-thread-secret'))
  assert.ok(!snapshotText(ic).includes('local-api-key-secret'))
  assert.ok(!ic.report.localPaths.length)
  assert.deepEqual(icBytes, original)
})

test('InfiniteCanvas 嵌套 storageKey 引用被递归收集并定位，缺失时阻断', () => {
  const nestedNode = {
    id: 'node-video-edit',
    type: 'video',
    title: '剪辑引用',
    position: { x: 740, y: 20 },
    width: 320,
    height: 180,
    metadata: { videoEdit: { content: 'preview', storageKey: 'video:two' }, status: 'success' },
  }
  const ok = parse(icArchive({ extraNodes: [nestedNode] }), 'ic')
  assert.equal(ok.report.ready, true)
  assert.equal(ok.report.references.length, 3)
  const field = 'projects.json#projects[0].project.nodes[2].metadata.videoEdit.storageKey'
  const nested = ok.report.references.find((item) => item.field === field)
  assert.ok(nested, '应收集嵌套的 storageKey 引用')
  assert.equal(nested.status, 'resolved')
  assert.equal(nested.role, 'video')
  assert.equal(nested.referencedBy, 'node-video-edit')
  assert.equal(nested.member, IC_VIDEO_PATH)
  assert.equal(ok.report.expectedWrites.assetReferences, 2)

  const missingNode = {
    ...nestedNode,
    id: 'node-video-missing',
    metadata: { videoEdit: { content: 'preview', storageKey: 'video:absent' } },
  }
  const missing = parse(icArchive({ extraNodes: [missingNode] }), 'ic')
  assert.equal(missing.report.ready, false)
  assert.ok(
    missing.report.missingMedia.some(
      (item) =>
        item.field === field &&
        item.expectedPath === 'storageKey:video:absent' &&
        item.reason === 'manifest_entry_missing' &&
        item.storageKey === 'video:absent',
    ),
  )
})

test('CY-Studio 合法归档可预检，报告包含封面、音频、本地路径与预计写入', () => {
  const cy = parse(cyArchive(), 'cy')
  assert.equal(cy.report.ready, true)
  assert.equal(cy.report.format.kind, 'cy-book')
  assert.equal(cy.report.format.version, 1)
  assert.equal(cy.report.format.workbench, 'cy')
  assert.equal(cy.projects[0]?.sourceId, '历史图书工程')
  assert.match(cy.projects[0]?.sourceVersion ?? '', /^[a-f0-9]{64}$/u)
  assert.equal(cy.report.references.length, 3)
  assert.equal(cy.report.expectedWrites.assetRecords, 3)
  assert.deepEqual(cy.report.localPaths, [{ location: 'project/render.log:1', value: '[REDACTED]' }])
  assert.doesNotMatch(JSON.stringify(cy.report), /Users|AppData|demo-node/u)
  const cover = cy.projects[0]?.media.find((media) => media.archiveMember === 'project/public/page-1.jpg')
  assert.equal(cover?.purpose, 'cover')
  assert.equal(cy.projects[0]?.media.find((media) => media.category === 'audio')?.mimeType, 'audio/mpeg')
  assert.deepEqual(cy.report.accountData.entries, [])
})

test('即梦合法归档与唯一嵌套 task.json 可预检，报告包含引用、账号与本地路径', () => {
  const jm = parse(jmArchive(), 'jm')
  assert.equal(jm.report.ready, true)
  assert.equal(jm.report.format.kind, 'jm-task')
  assert.equal(jm.report.format.version, 1)
  assert.equal(jm.report.format.workbench, 'jm')
  assert.equal(jm.projects[0]?.sourceId, 'a1b2c3d4e5f6')
  assert.equal(jm.projects[0]?.sourceVersion, '2026-12-24 10:30:00')
  assert.equal(jm.report.references.length, 6)
  assert.equal(jm.report.expectedWrites.assetReferences, 6)
  assert.ok(jm.report.localPaths.some((item) => item.location === 'task.json#finished_file'))
  assert.ok(jm.report.localPaths.some((item) => item.location === 'task.json#events[0].text'))
  assert.ok(jm.report.accountData.entries.some((entry) => entry.key === 'jimeng_account'))
  assert.ok(!snapshotText(jm).includes('demo-account'))

  const nested = parse(jmArchive({ prefix: 'tasks/a1b2c3d4e5f6/' }), 'jm')
  assert.equal(nested.report.ready, true)
  assert.equal(nested.report.format.manifest, 'tasks/a1b2c3d4e5f6/task.json')
  assert.deepEqual(nested.report.missingMedia, [])

  const withHistory = parse(
    jmArchive({
      extra: [
        {
          name: 'history/round-1/task.json',
          data: JSON.stringify(jmTask({ id: 'b2c3d4e5f6a1', name: '上一轮历史' })),
        },
      ],
    }),
    'jm',
  )
  assert.equal(withHistory.report.ready, true)
  assert.equal(withHistory.report.format.manifest, 'task.json')
  assert.equal(withHistory.projects[0]?.sourceId, 'a1b2c3d4e5f6')
})

test('账号数据仅在用户选择时保留，凭据始终剥离', () => {
  const bytes = icArchive()
  const excluded = parse(bytes, 'ic')
  const included = parse(bytes, 'ic', { includeAccountData: true })
  assert.equal(included.report.ready, true)
  assert.ok(!snapshotText(excluded).includes('local-thread-secret'))
  assert.ok(snapshotText(included).includes('local-thread-secret'))
  assert.ok(!snapshotText(included).includes('local-api-key-secret'))
  assert.equal(included.projects[0]?.sourceDigest, excluded.projects[0]?.sourceDigest)
  assert.notDeepEqual(included.report.accountData.entries, excluded.report.accountData.entries)
})

test('缺失媒体与成员摘要不符会阻断并定位到字段或成员', () => {
  const missing = parse(cyArchive({ audioMember: false }), 'cy')
  assert.equal(missing.report.ready, false)
  assert.deepEqual(
    missing.report.missingMedia.map((item) => [item.field, item.expectedPath]),
    [['project/data.json#audio', 'project/public/audio']],
  )
  assert.ok(
    missing.report.findings.some(
      (item) => item.code === 'MISSING_MEDIA' && item.location === 'project/data.json#audio',
    ),
  )
  assert.ok(findingCodes(missing).includes('MISSING_MEDIA'))

  const omittedVideo = parse(icArchive({ omit: [IC_VIDEO_PATH] }), 'ic')
  assert.equal(omittedVideo.report.ready, false)
  assert.equal(omittedVideo.report.missingMedia[0]?.expectedPath, IC_VIDEO_PATH)

  const wrongDigest = parse(icArchive({ fileDigest: 'a'.repeat(64) }), 'ic')
  assert.equal(wrongDigest.report.ready, false)
  assert.ok(wrongDigest.report.findings.some((item) => item.code === 'MEDIA_DIGEST_MISMATCH'))
  assert.deepEqual(
    wrongDigest.report.digestMismatches.map((item) => item.path),
    [IC_IMAGE_PATH],
  )
  assert.equal(wrongDigest.report.digestMismatches[0]?.expected, 'a'.repeat(64))
  assert.equal(wrongDigest.report.digestMismatches[0]?.actual, sha256Hex(icImageBytes()))

  const nodeMissing = parse(icArchive({ nodeStorageKey: 'video:absent' }), 'ic')
  assert.equal(nodeMissing.report.ready, false)
  assert.ok(nodeMissing.report.missingMedia.some((item) => item.reason === 'manifest_entry_missing'))
})

test('InfiniteCanvas 未声明 sha256 时仍校验文件字节数并拒绝错尺寸', () => {
  const manifest = icManifest()
  const projects = manifest.projects as { files: Record<string, unknown>[] }[]
  const file = projects[0]?.files[0]
  assert.ok(file)
  delete file.sha256
  file.bytes = 999
  const archive = buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: IC_IMAGE_PATH, data: icImageBytes() },
    { name: IC_VIDEO_PATH, data: icVideoBytes() },
  ])
  const parsed = parse(archive, 'ic')
  assert.equal(parsed.report.ready, false)
  assert.ok(
    parsed.report.findings.some(
      (item) =>
        item.code === 'MEDIA_SIZE_MISMATCH' && item.location === 'projects.json#projects[0].files[0].bytes',
    ),
  )
})

test('InfiniteCanvas 同来源版本与清单但成员内容变化时来源摘要不同', () => {
  const manifest = icManifest()
  const projects = manifest.projects as { files: Record<string, unknown>[] }[]
  for (const file of projects[0]?.files ?? []) delete file.sha256
  const variant = Buffer.from(icImageBytes())
  variant[variant.length - 1] = 0x32
  const archiveOf = (image: Buffer) =>
    buildZip([
      { name: 'projects.json', data: JSON.stringify(manifest) },
      { name: IC_IMAGE_PATH, data: image },
      { name: IC_VIDEO_PATH, data: icVideoBytes() },
    ])
  const original = parse(archiveOf(icImageBytes()), 'ic')
  const changed = parse(archiveOf(variant), 'ic')
  assert.equal(original.report.ready, true)
  assert.equal(changed.report.ready, true)
  assert.equal(original.projects[0]?.sourceVersion, changed.projects[0]?.sourceVersion)
  assert.notEqual(original.projects[0]?.sourceDigest, changed.projects[0]?.sourceDigest)
})

test('路径越界、符号链接、重复成员与损坏包均给出可定位拒绝报告', () => {
  const traversal = parse(icTraversalArchive(), 'ic')
  assert.equal(traversal.report.ready, false)
  assert.ok(
    traversal.report.findings.some(
      (item) => item.code === 'PATH_TRAVERSAL' && item.location === 'member:../escape.txt',
    ),
  )

  const symlink = parse(icSymlinkArchive(), 'ic')
  assert.equal(symlink.report.ready, false)
  assert.ok(
    symlink.report.findings.some(
      (item) =>
        item.code === 'SYMLINK_MEMBER' && item.location === 'member:projects/ic-project-1/files/link.png',
    ),
  )

  const symlinkDir = parse(icArchive({ extra: [symlinkEntry('link-dir/', '/tmp')] }), 'ic')
  assert.equal(symlinkDir.report.ready, false)
  assert.ok(
    symlinkDir.report.findings.some(
      (item) => item.code === 'SYMLINK_MEMBER' && item.location === 'member:link-dir/',
    ),
  )

  const badCrc = parse(icArchive({ extra: [{ name: 'broken.bin', data: 'broken', corruptCrc: true }] }), 'ic')
  assert.equal(badCrc.report.ready, false)
  assert.ok(badCrc.report.damagedMembers.some((member) => member.path === 'broken.bin'))
  assert.ok(
    badCrc.report.findings.some(
      (item) => item.code === 'MEMBER_CRC_MISMATCH' && item.location === 'member:broken.bin',
    ),
  )

  const duplicate = parse(icArchive({ extra: [{ name: IC_IMAGE_PATH, data: icImageBytes() }] }), 'ic')
  assert.equal(duplicate.report.ready, false)
  assert.ok(findingCodes(duplicate).includes('DUPLICATE_MEMBER'))

  const encrypted = parse(icArchive({ extra: [{ name: 'secret.txt', data: 'x', flags: 0x0001 }] }), 'ic')
  assert.equal(encrypted.report.ready, false)
  assert.ok(findingCodes(encrypted).includes('ENCRYPTED_MEMBER'))

  const truncated = parse(icArchive().subarray(0, 32), 'ic')
  assert.equal(truncated.report.ready, false)
  assert.ok(
    truncated.report.findings.some(
      (item) => item.code.startsWith('ARCHIVE_') || item.code === 'ZIP_TRUNCATED',
    ),
  )

  const corruptManifest = buildZip([{ name: 'projects.json', data: '{not json' }])
  const parsed = parse(corruptManifest, 'ic')
  assert.equal(parsed.report.ready, false)
  assert.ok(findingCodes(parsed).includes('MANIFEST_INVALID_JSON'))
})

test('错摘要、错版本、不受支持格式与工作台错配均被拒绝', () => {
  const wrongArchiveDigest = parse(icArchive(), 'ic', { archiveSha256: 'f'.repeat(64) })
  assert.equal(wrongArchiveDigest.report.ready, false)
  assert.ok(
    wrongArchiveDigest.report.findings.some(
      (item) => item.code === 'ARCHIVE_DIGEST_MISMATCH' && item.location === 'archive',
    ),
  )

  const icVersion = parse(icArchive({ version: 2 }), 'ic')
  assert.ok(
    icVersion.report.findings.some(
      (item) => item.code === 'UNSUPPORTED_VERSION' && item.location === 'projects.json#version',
    ),
  )
  const cyVersion = parse(cyArchive({ formatVersion: 2 }), 'cy')
  assert.ok(
    cyVersion.report.findings.some(
      (item) => item.code === 'UNSUPPORTED_VERSION' && item.location === 'project/data.json#formatVersion',
    ),
  )
  const jmVersion = parse(jmArchive({ formatVersion: 2 }), 'jm')
  assert.ok(
    jmVersion.report.findings.some(
      (item) => item.code === 'UNSUPPORTED_VERSION' && item.location === 'task.json#formatVersion',
    ),
  )

  const unsupported = parse(unsupportedArchive(), 'ic')
  assert.equal(unsupported.report.ready, false)
  assert.equal(unsupported.report.format.kind, 'unsupported')
  assert.ok(
    unsupported.report.findings.some(
      (item) => item.code === 'UNSUPPORTED_FORMAT' && item.location === 'archive',
    ),
  )

  const assetBundle = parse(icAssetBundleArchive(), 'ic')
  assert.equal(assetBundle.report.ready, false)
  assert.ok(
    assetBundle.report.findings.some(
      (item) => item.code === 'UNSUPPORTED_FORMAT' && item.location === 'assets.json#app',
    ),
  )

  const mismatch = parse(icArchive(), 'cy')
  assert.equal(mismatch.report.ready, false)
  assert.ok(mismatch.report.findings.some((item) => item.code === 'FORMAT_WORKBENCH_MISMATCH'))
})

test('素材引用的越界路径和无法解析字段被定位并阻断', () => {
  const escapedTask = jmTask({ assets: { person: '../escape.mp4' } })
  const escaped = parse(jmArchive({ task: escapedTask }), 'jm')
  assert.equal(escaped.report.ready, false)
  assert.ok(
    escaped.report.findings.some(
      (item) => item.code === 'PATH_TRAVERSAL' && item.location === 'task.json#assets.person',
    ),
  )

  const badScene = cyData({
    scenes: [{ id: 'scene-1', from: 0, to: 60, title: '开场', page: 'bad', media: null }],
  })
  const bad = parse(cyArchive({ data: badScene } as never), 'cy')
  assert.equal(bad.report.ready, false)
  assert.ok(
    bad.report.findings.some(
      (item) => item.code === 'UNPARSEABLE_FIELD' && item.location === 'project/data.json#scenes[0].page',
    ),
  )
  assert.ok(bad.report.unparseableFields.some((item) => item.field === 'project/data.json#scenes[0].page'))
})

test('CY 清单的相对音频名只匹配 public 下的 basename，不能猜测或越界', () => {
  const name = 'project/public/voice.wav'
  const data = Buffer.from('synthetic wav')
  const extra = [{ name, data }]
  const named = parse(cyArchive({ audio: 'takes/voice.wav', audioMember: false, extra }), 'cy')
  assert.equal(named.report.ready, true)
  const reference = named.report.references.find((entry) => entry.role === 'audio')
  assert.equal(reference?.member, name)
  assert.equal(reference?.sha256, sha256Hex(data))
  assert.equal(reference?.mimeType, 'audio/wav')
  assert.deepEqual(named.projects[0]?.media.find((item) => item.category === 'audio')?.data, data)
  const legacy = parse(cyArchive({ audio: 'audio' }), 'cy')
  assert.equal(legacy.report.ready, true)
  assert.equal(
    legacy.report.references.find((entry) => entry.role === 'audio')?.member,
    'project/public/audio',
  )
  for (const audio of [
    '../voice.wav',
    '/tmp/voice.wav',
    'C:\\test\\voice.wav',
    'a//voice.wav',
    'file:/tmp/voice.wav',
  ]) {
    const bad = parse(cyArchive({ audio, extra }), 'cy')
    assert.equal(bad.report.ready, false)
    assert.ok(
      bad.report.findings.some((f) => f.location === 'project/data.json#audio' && f.code.startsWith('PATH_')),
    )
    assert.equal(
      bad.projects[0]?.media.some((item) => item.category === 'audio'),
      false,
    )
  }
  const image = parse(cyArchive({ audio: 'page-1.jpg', audioMember: false }), 'cy')
  assert.equal(image.report.ready, false)
  assert.ok(findingCodes(image).includes('UNPARSEABLE_FIELD'))
  const missing = parse(cyArchive({ audio: 'other.wav', audioMember: false, extra }), 'cy')
  assert.equal(missing.report.ready, false)
  assert.ok(findingCodes(missing).includes('MISSING_MEDIA'))
})
