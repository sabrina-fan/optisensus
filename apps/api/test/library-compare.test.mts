import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildComparison } from '../src/library/comparison.ts'
import { LibraryError } from '../src/library/errors.ts'
import {
  parseCompareBody,
  parseListQuery,
  parseSelectionBody,
  parseUploadHeaders,
} from '../src/library/policy.ts'
import type { LibraryItemRecord } from '../src/library/types.ts'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function remoteItem(relativePath: string, sha256: string, byteSize: number, id: string): LibraryItemRecord {
  return {
    id: `lit_${id.padEnd(36, '0')}`,
    scope: { workspaceId: 'ws', ownerNamespace: 'ns', workbench: 'cy', projectId: 'prj' },
    relativePath,
    fileName: relativePath.split('/').at(-1)!,
    kind: 'video',
    category: 'flip',
    purpose: 'footage',
    bookId: null,
    sha256,
    byteSize,
    contentType: 'video/mp4',
    takeKey: '1'.repeat(24),
    durationMs: 3000,
    width: 1080,
    height: 1920,
    corrupt: false,
    asset: { assetId: 'ast', versionLinkId: 'alv', versionId: 'av', referenceId: 'ref' },
    createdByUserId: 'user',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

test('CY-002 目录重选比对新增、变更、未变、移除及忽略项', () => {
  const remote = [
    remoteItem('素材/unchanged.mp4', HASH_A, 100, 'unchanged'),
    remoteItem('素材/changed.mp4', HASH_A, 100, 'changed'),
    remoteItem('素材/removed.mp4', HASH_A, 100, 'removed'),
    remoteItem('.hidden/old.mp4', HASH_A, 100, 'hiddenold'),
  ]
  const input = parseCompareBody({
    files: [
      { relativePath: '素材/unchanged.mp4', size: 100, sha256: HASH_A, hidden: false },
      { relativePath: '素材/changed.mp4', size: 120, sha256: HASH_B },
      { relativePath: '素材/new.mp4', size: 50, sha256: HASH_B },
      { relativePath: '素材/folder/new.MP4', size: 50, sha256: HASH_B },
      { relativePath: '素材/flag-hidden.mp4', size: 50, sha256: HASH_B, hidden: true },
      { relativePath: '.hidden/a.mp4', size: 50, sha256: HASH_B },
      { relativePath: '素材/~temp.mp4', size: 50, sha256: HASH_B },
      { relativePath: '素材/notes.txt', size: 50, sha256: HASH_B },
      { relativePath: '素材/big.mp4', size: 300_000_001, sha256: HASH_B },
      { relativePath: '素材/empty.mp4', size: 0, sha256: HASH_B },
    ],
  })
  assert.ok(input.ok)
  const comparison = buildComparison(input.value.files, remote)
  assert.deepEqual(comparison.counts, { added: 2, changed: 1, unchanged: 1, removed: 2, ignored: 6 })
  const byPath = new Map(comparison.files.map((file) => [file.relativePath, file]))
  const checkFile = (path: string, change: string, uploadRequired: boolean) => {
    const file = byPath.get(path)!
    assert.equal(file.change, change)
    assert.equal(file.uploadRequired, uploadRequired)
  }
  checkFile('素材/unchanged.mp4', 'unchanged', false)
  checkFile('素材/changed.mp4', 'changed', true)
  checkFile('素材/new.mp4', 'added', true)
  checkFile('素材/folder/new.MP4', 'added', true)
  checkFile('素材/removed.mp4', 'removed', false)
  checkFile('.hidden/old.mp4', 'removed', false)
  const reasons = new Map(comparison.ignored.map((entry) => [entry.relativePath, entry.reason]))
  assert.equal(reasons.get('素材/flag-hidden.mp4'), 'hidden')
  assert.equal(reasons.get('.hidden/a.mp4'), 'hidden')
  assert.equal(reasons.get('素材/~temp.mp4'), 'hidden')
  assert.equal(reasons.get('素材/notes.txt'), 'unsupported')
  assert.equal(reasons.get('素材/big.mp4'), 'oversize')
  assert.equal(reasons.get('素材/empty.mp4'), 'empty')
})

test('CY-002 目录重选拒绝重复路径与越界路径并标记身份篡改', () => {
  assert.throws(
    () =>
      buildComparison(
        [
          { relativePath: '素材/a.mp4', size: 10, sha256: HASH_A, hidden: false },
          { relativePath: '素材\\a.mp4', size: 10, sha256: HASH_A, hidden: false },
        ],
        [],
      ),
    (error: unknown) => error instanceof LibraryError && error.code === 'INVALID_LIBRARY_INPUT',
  )
  assert.throws(
    () => buildComparison([{ relativePath: '../a.mp4', size: 10, sha256: HASH_A, hidden: false }], []),
    (error: unknown) => error instanceof LibraryError && error.code === 'INVALID_LIBRARY_INPUT',
  )
  const tampered = parseCompareBody({ files: [], workspaceId: 'ws' })
  assert.equal(tampered.ok, false)
  if (!tampered.ok) assert.equal(tampered.tampered, true)
})

test('CY-002 列表与选镜请求解析校验分类、用途、场景和身份字段', () => {
  const list = parseListQuery({ purpose: 'footage', category: 'flip', bookId: '0123456789abcdef' })
  assert.ok(list.ok)
  assert.equal(parseListQuery({ purpose: 'invalid' }).ok, false)
  assert.equal(parseListQuery({ unknown: 'x' }).ok, false)
  const selection = parseSelectionBody({
    bookId: '0123456789abcdef',
    fps: 30,
    scenes: [{ kind: 'book', text: '翻书 翻页', from: 0, to: 30 }],
  })
  assert.ok(selection.ok)
  assert.equal(selection.value.purpose, 'footage')
  assert.equal(selection.value.batchId, '')
  assert.equal(parseSelectionBody({ bookId: '0123456789abcdef', fps: 0, scenes: [] }).ok, false)
  assert.equal(
    parseSelectionBody({
      bookId: '0123456789abcdef',
      fps: 30,
      scenes: [{ kind: 'book', text: 'x', from: 30, to: 30 }],
    }).ok,
    false,
  )
  const tampered = parseSelectionBody({
    bookId: '0123456789abcdef',
    fps: 30,
    scenes: [],
    workspaceId: 'ws',
  })
  assert.equal(tampered.ok, false)
  if (!tampered.ok) assert.equal(tampered.tampered, true)
})

test('CY-002 上传头解析归一化路径并校验分类、用途与图书编号', () => {
  const parsed = parseUploadHeaders({
    path: '素材目录\\翻书/翻页.MP4',
    category: 'flip',
    purpose: 'footage',
    bookId: null,
    expectedSha256: HASH_A,
  })
  assert.ok(parsed.ok)
  assert.equal(parsed.value.relativePath.path, '素材目录/翻书/翻页.MP4')
  assert.equal(parsed.value.relativePath.fileName, '翻页.MP4')
  assert.equal(parsed.value.kind, 'video')
  assert.equal(parsed.value.contentType, 'video/mp4')
  assert.equal(parsed.value.bookId, null)
  assert.equal(parsed.value.expectedSha256, HASH_A)
  assert.equal(parseUploadHeaders({ path: '.hidden/a.mp4', category: 'flip', purpose: 'footage' }).ok, false)
  assert.equal(parseUploadHeaders({ path: 'a.txt', category: 'flip', purpose: 'footage' }).ok, false)
  assert.equal(parseUploadHeaders({ path: 'a.mp4', category: 'bad', purpose: 'footage' }).ok, false)
  assert.equal(
    parseUploadHeaders({ path: 'a.mp4', category: 'flip', purpose: 'footage', bookId: 'bad' }).ok,
    false,
  )
})

test('CY-002 重选按规范路径分组，保留本地写法和未匹配的历史记录', () => {
  const upper = remoteItem('素材/A.mp4', HASH_A, 100, 'upper')
  const lower = remoteItem('素材/a.mp4', HASH_B, 100, 'lower')
  const other = remoteItem('另册/É.mp4', HASH_A, 100, 'other')
  const local = { relativePath: '素材/a.mp4', size: 100, sha256: HASH_B, hidden: false }
  const accent = { ...local, relativePath: '另册/e\u0301.MP4' }
  for (const remote of [
    [upper, lower, other],
    [other, lower, upper],
  ]) {
    const result = buildComparison([local, accent], remote)
    assert.deepEqual(result.counts, { added: 0, changed: 1, unchanged: 1, removed: 1, ignored: 0 })
    const byId = new Map(result.files.map((file) => [file.remote?.id, file]))
    assert.equal(byId.get(lower.id)?.change, 'unchanged')
    assert.equal(byId.get(upper.id)?.change, 'removed')
    assert.equal(byId.get(other.id)?.relativePath, accent.relativePath)
    assert.equal(byId.get(other.id)?.uploadRequired, true)
  }
  assert.throws(() => buildComparison([{ ...local, relativePath: '素材/A.MP4' }], [upper, lower]), {
    code: 'LIBRARY_ITEM_CONFLICT',
  })
})

test('CY-002 仅大小写变化时复用原编号，跨目录同名独立，同批重复拒绝', () => {
  const remote = remoteItem('翻书/A.mp4', HASH_A, 100, 'original')
  const file = { relativePath: '翻书/a.mp4', size: 100, sha256: HASH_A, hidden: false }
  const comparison = buildComparison([file, { ...file, relativePath: '内页/a.mp4' }], [remote])
  assert.deepEqual(comparison.counts, { added: 1, changed: 0, unchanged: 1, removed: 0, ignored: 0 })
  const same = comparison.files.find((entry) => entry.relativePath === file.relativePath)
  assert.equal(same?.remote?.id, remote.id)
  assert.equal(same?.uploadRequired, false)
  assert.throws(() => buildComparison([file, { ...file, relativePath: remote.relativePath }], []), {
    code: 'INVALID_LIBRARY_INPUT',
  })
})
