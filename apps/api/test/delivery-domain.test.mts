import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import {
  createManifest,
  DeliveryError,
  parseCreateArchiveBody,
  parseEmptyBody,
  parseListArchivesQuery,
  canonicalJson,
  type DeliveryItemRecord,
  type DeliveryWorkbench,
} from '../src/delivery/index.ts'

const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')

function bodyFor(_workbench: DeliveryWorkbench, kind: string, bytes = Buffer.from('synthetic-delivery')) {
  return {
    items: [
      {
        itemKey: 'main',
        kind,
        fileName: 'deliver.bin',
        contentType: 'application/octet-stream',
        byteSize: bytes.length,
        sha256: sha(bytes),
        contentBase64: bytes.toString('base64'),
      },
    ],
  }
}

function parseWith(workbench: DeliveryWorkbench, body: unknown) {
  return parseCreateArchiveBody(body, workbench, new Date('2026-12-24T23:30:00.000Z'))
}

test('三类工作台仅接受各自的交付项类型并默认按 UTC 日期归档', () => {
  const cases: [DeliveryWorkbench, string][] = [
    ['ic', 'canvas'],
    ['cy', 'video'],
    ['jm', 'segment'],
  ]
  for (const [workbench, kind] of cases) {
    const parsed = parseWith(workbench, bodyFor(workbench, kind))
    assert.equal(parsed.ok, true)
    if (!parsed.ok) continue
    assert.equal(parsed.value.archiveDate, '2026-12-24')
    assert.equal(parsed.value.items[0]?.kind, kind)
    assert.match(parsed.value.requestHash, /^[0-9a-f]{64}$/u)
  }
  for (const [workbench, kind] of [
    ['ic', 'video'],
    ['cy', 'canvas'],
    ['jm', 'subtitle'],
  ] as const) {
    const parsed = parseWith(workbench, bodyFor(workbench, kind))
    assert.equal(parsed.ok, false)
    if (!parsed.ok) assert.equal(parsed.code, 'DELIVERY_KIND_MISMATCH')
  }
})

test('归档日期、摘要、类型文件和重复项严格校验，篡改身份字段被标记', () => {
  const valid = parseWith('ic', bodyFor('ic', 'canvas'))
  assert.equal(valid.ok, true)
  const bytes = Buffer.from('synthetic-delivery')
  const mismatch = bodyFor('ic', 'canvas', bytes)
  mismatch.items[0]!.sha256 = '0'.repeat(64)
  const mismatchParsed = parseWith('ic', mismatch)
  assert.equal(mismatchParsed.ok, false)
  if (!mismatchParsed.ok) assert.equal(mismatchParsed.code, 'DELIVERY_DIGEST_MISMATCH')

  const badDate = { ...bodyFor('ic', 'canvas'), archiveDate: '2026-02-30' }
  assert.equal(parseWith('ic', badDate).ok, false)
  const badDateType = { ...bodyFor('ic', 'canvas'), archiveDate: '2026-2-3' }
  assert.equal(parseWith('ic', badDateType).ok, false)
  const fakeDigest = bodyFor('ic', 'canvas')
  fakeDigest.items[0]!.sha256 = sha('other')
  assert.equal(parseWith('ic', fakeDigest).ok, false)
  const duplicate = bodyFor('ic', 'canvas')
  duplicate.items.push({ ...duplicate.items[0]! })
  assert.equal(parseWith('ic', duplicate).ok, false)
  const badName = bodyFor('ic', 'canvas')
  badName.items[0]!.fileName = '../escape.png'
  assert.equal(parseWith('ic', badName).ok, false)

  const tampered = parseWith('ic', { ...bodyFor('ic', 'canvas'), ownerNamespace: 'ns_other' })
  assert.equal(tampered.ok, false)
  if (!tampered.ok) assert.equal(tampered.tampered, true)
  assert.equal(parseWith('ic', { ...bodyFor('ic', 'canvas'), extra: 1 }).ok, false)
})

test('拒绝本机目录路径字段且空请求体不接受夹带字段', () => {
  for (const field of ['outputDirectory', 'localPath', 'desktopPath', 'downloadDirectory']) {
    const parsed = parseWith('ic', { ...bodyFor('ic', 'canvas'), [field]: '/tmp/out' })
    assert.equal(parsed.ok, false)
    if (!parsed.ok) assert.equal(parsed.code, 'DELIVERY_LOCAL_PATH_FORBIDDEN')
  }
  assert.equal(parseEmptyBody(undefined).ok, true)
  assert.equal(parseEmptyBody({}).ok, true)
  const extra = parseEmptyBody({ outputDirectory: '/tmp' })
  assert.equal(extra.ok, false)
  if (!extra.ok) assert.equal(extra.code, 'DELIVERY_LOCAL_PATH_FORBIDDEN')
  assert.equal(parseEmptyBody({ workspaceId: 'ws_fake' }).ok, false)
  assert.equal(parseListArchivesQuery({ date: '2026-12-24' }).ok, true)
  assert.equal(parseListArchivesQuery({ date: '2026-13-01' }).ok, false)
  assert.equal(parseListArchivesQuery({ month: '2026-12' }).ok, false)
})

test('清单摘要按规范化 JSON 计算且篡改或重排字段可被识别', () => {
  const record = (position: number, key: string): DeliveryItemRecord => ({
    id: `it_${key}`,
    archiveId: 'arc_domain',
    workspaceId: 'ws_domain',
    ownerNamespace: `ns_${'a'.repeat(32)}`,
    workbench: 'ic',
    projectId: 'prj_domain',
    position,
    itemKey: key,
    kind: 'canvas',
    fileName: `${key}.png`,
    contentType: 'image/png',
    byteSize: 12,
    sha256: sha(key),
    content: null,
    status: 'uploaded',
    platformVersionId: `av_${key}`,
    attempts: 1,
    lastErrorCode: null,
    createdAt: new Date('2026-12-24T00:00:00.000Z'),
    updatedAt: new Date('2026-12-24T00:00:00.000Z'),
  })
  const { manifest, manifestSha256 } = createManifest({
    archiveId: 'arc_domain',
    workbench: 'ic',
    projectId: 'prj_domain',
    archiveDate: '2026-12-24',
    generatedAt: '2026-12-24T00:00:00.000Z',
    items: [record(1, 'second'), record(0, 'first')],
  })
  assert.deepEqual(
    manifest.items.map((item) => item.itemKey),
    ['first', 'second'],
  )
  assert.equal(manifest.totalByteSize, 24)
  assert.equal(manifestSha256, sha(canonicalJson(manifest)))
  assert.ok(canonicalJson({ b: 1, a: { d: 2, c: 3 } }).endsWith('{"a":{"c":3,"d":2},"b":1}'))

  const reordered = JSON.parse(JSON.stringify(manifest)) as Record<string, unknown>
  reordered.generatedAt = '2026-12-25T00:00:00.000Z'
  const recomputed = sha(canonicalJson(reordered))
  assert.notEqual(recomputed, manifestSha256)
})

test('交付领域与接口源码不依赖本机文件系统写入或桌面下载路径', () => {
  const directory = new URL('../src/', import.meta.url)
  const names = readdirSync(fileURLToPath(directory)).filter(
    (name) => name.startsWith('delivery') && name.endsWith('.ts'),
  )
  const domainDirectory = new URL('../src/delivery/', import.meta.url)
  const domainNames = readdirSync(fileURLToPath(domainDirectory))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => `delivery/${name}`)
  assert.ok(names.length >= 6)
  for (const name of [...names, ...domainNames]) {
    const content = readFileSync(new URL(name, directory), 'utf8')
    assert.doesNotMatch(content, /node:fs|node:os|writeFile|createWriteStream|mkdirSync|sendFile/u, name)
    assert.doesNotMatch(content, /content-disposition|application\/octet-stream/u, name)
  }
})

test('领域错误保持明确错误码', () => {
  const error = new DeliveryError('DELIVERY_GRANT_ACTIVE', 'download grant active')
  assert.equal(error.name, 'DeliveryError')
  assert.equal(error.code, 'DELIVERY_GRANT_ACTIVE')
})
