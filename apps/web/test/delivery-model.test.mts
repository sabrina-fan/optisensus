import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  archiveSummaryOf,
  bytesToBase64,
  deliveryContentType,
  deliveryItemKey,
  DELIVERY_WORKBENCH_CONFIG,
  formatBytes,
  grantExpired,
  MAX_DELIVERY_ITEM_BYTES,
  MAX_DELIVERY_TOTAL_BYTES,
  sha256HexBytes,
  shortDigest,
  statusLabel,
  todayArchiveDate,
  validateDeliverySelection,
  type DeliveryArchiveView,
} from '../lib/delivery-model.ts'
import {
  errorMessageOf,
  parseArchiveList,
  parseArchiveView,
  parseGrantView,
  parseRetryResult,
} from '../lib/delivery-parsers.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const sha = 'a'.repeat(64)

function manifestValue(): Record<string, unknown> {
  return {
    schema: 'optisensus.delivery.v1',
    archiveId: 'arc-1',
    workbench: 'ic',
    projectId: 'prj-1',
    archiveDate: '2026-12-24',
    generatedAt: '2026-12-24T08:00:00.000Z',
    totalByteSize: 4,
    items: [
      {
        itemKey: 'item-1-canvas',
        kind: 'canvas',
        fileName: 'canvas.png',
        contentType: 'image/png',
        byteSize: 4,
        sha256: sha,
        versionId: 'ver-1',
      },
    ],
  }
}

function itemValue(): Record<string, unknown> {
  return {
    id: 'itm-1',
    itemKey: 'item-1-canvas',
    kind: 'canvas',
    kindLabel: '画布',
    fileName: 'canvas.png',
    contentType: 'image/png',
    byteSize: 4,
    sha256: sha,
    status: 'uploaded',
    versionId: 'ver-1',
    attempts: 1,
    lastErrorCode: null,
    updatedAt: '2026-12-24T08:00:00.000Z',
  }
}

function archiveRecord(): Record<string, unknown> {
  return {
    id: 'arc-1',
    projectId: 'prj-1',
    workbench: 'ic',
    archiveDate: '2026-12-24',
    archiveKey: 'daily-2026-12-24',
    status: 'complete',
    manifestSha256: 'b'.repeat(64),
    generatedAt: '2026-12-24T08:00:00.000Z',
    itemCount: 1,
    uploadedCount: 1,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
    manifest: manifestValue(),
    items: [itemValue()],
  }
}

test('三类工作台交付入口与日期、摘要辅助函数符合约定', async () => {
  assert.deepEqual(Object.keys(DELIVERY_WORKBENCH_CONFIG).sort(), ['cy', 'ic', 'jm'])
  assert.deepEqual(
    DELIVERY_WORKBENCH_CONFIG.ic.kinds.map((entry) => entry.kind),
    ['canvas', 'media', 'scene'],
  )
  assert.deepEqual(
    DELIVERY_WORKBENCH_CONFIG.cy.kinds.map((entry) => entry.kind),
    ['video', 'subtitle', 'project'],
  )
  assert.deepEqual(
    DELIVERY_WORKBENCH_CONFIG.jm.kinds.map((entry) => entry.kind),
    ['segment', 'final', 'draft'],
  )
  for (const config of Object.values(DELIVERY_WORKBENCH_CONFIG)) {
    assert.ok(config.eyebrow.startsWith('DELIVERY'))
    assert.ok(config.description.length > 10)
    assert.ok(config.kinds.some((entry) => entry.kind === config.primaryKind))
  }
  assert.equal(todayArchiveDate(new Date('2026-12-24T23:30:00-05:00')), '2026-12-25')
  assert.equal(shortDigest(sha), 'aaaaaaaa…aaaaaaaa')
  assert.equal(shortDigest(null), '—')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2.0 KB')
  assert.equal(statusLabel('complete'), '已归档')
  assert.equal(statusLabel('partial_failure'), '部分失败，可补传')
})

test('交付载荷生成、类型推断与选择校验拒绝非法内容', async () => {
  const bytes = new TextEncoder().encode('hello')
  assert.equal(
    await sha256HexBytes(bytes),
    '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
  )
  assert.equal(bytesToBase64(bytes), Buffer.from('hello').toString('base64'))
  assert.equal(deliveryItemKey(0, 'storyboard.v2.png'), 'item-1-storyboard.v2')
  assert.equal(deliveryItemKey(0, '画布 终稿.png'), 'item-1-file')
  assert.equal(deliveryContentType('clip.mp4', 'invalid type'), 'video/mp4')
  assert.equal(deliveryContentType('a.bin', 'Application/JSON; charset=utf-8'), 'application/json')
  assert.equal(deliveryContentType('a.unknown', 'not a type'), 'application/octet-stream')

  const valid = { fileName: 'canvas.png', byteSize: 1024, kind: 'canvas' as const }
  assert.equal(validateDeliverySelection([valid], 'ic'), undefined)
  assert.match(validateDeliverySelection([], 'ic') ?? '', /请先选择/u)
  assert.match(validateDeliverySelection([valid], 'cy') ?? '', /不匹配/u)
  assert.match(validateDeliverySelection([{ ...valid, byteSize: 0 }], 'ic') ?? '', /为空/u)
  assert.match(
    validateDeliverySelection([{ ...valid, byteSize: MAX_DELIVERY_ITEM_BYTES + 1 }], 'ic') ?? '',
    /上限/u,
  )
  const oversizedTotal = Array.from({ length: 3 }, (_, index) => ({
    ...valid,
    fileName: `part-${index}.png`,
    byteSize: Math.ceil(MAX_DELIVERY_TOTAL_BYTES / 2.5),
  }))
  assert.match(validateDeliverySelection(oversizedTotal, 'ic') ?? '', /总大小超过/u)
})

test('归档、清单、授权与重试响应解析严格且剥离摘要视图', () => {
  const archive = parseArchiveView({ status: 'ok', archive: archiveRecord() })
  assert.ok(archive)
  assert.equal(archive.status, 'complete')
  assert.equal(archive.manifest?.items[0]?.versionId, 'ver-1')
  assert.equal(archive.items[0]?.kindLabel, '画布')
  const summary = archiveSummaryOf(archive)
  assert.equal('manifest' in summary, false)
  assert.equal('items' in summary, false)
  assert.equal(summary.archiveKey, 'daily-2026-12-24')

  const list = parseArchiveList({ status: 'ok', archives: [summary] })
  assert.equal(list?.length, 1)
  const retry = parseRetryResult({
    status: 'ok',
    archive: archiveRecord(),
    retriedItemKeys: ['item-1-canvas'],
  })
  assert.deepEqual(retry?.retriedItemKeys, ['item-1-canvas'])

  const grant = { ...grantEnvelope() }
  assert.equal(parseGrantView(grant)?.grantId, 'grt-1')
  assert.equal(errorMessageOf({ message: '合成错误' }, 'fallback'), '合成错误')
  assert.equal(errorMessageOf({ message: 'x'.repeat(201) }, 'fallback'), 'fallback')
  assert.equal(errorMessageOf(null, 'fallback'), 'fallback')
})

function grantEnvelope(): Record<string, unknown> {
  return {
    status: 'ok',
    grant: {
      grantId: 'grt-1',
      archiveId: 'arc-1',
      itemId: 'itm-1',
      versionId: 'ver-1',
      url: 'http://127.0.0.1/v1/cos/grants/grt-1',
      method: 'GET',
      purpose: 'transfer',
      expiresAt: '2026-12-24T08:01:00.000Z',
      renewedFromGrantId: null,
    },
  }
}

test('异常响应返回空值，不把未校验载荷带入界面', () => {
  const badWorkbench = archiveRecord()
  badWorkbench.workbench = 'other'
  assert.equal(parseArchiveView({ status: 'ok', archive: badWorkbench }), undefined)
  const badManifest = archiveRecord()
  badManifest.manifest = { schema: 'x' }
  assert.equal(parseArchiveView({ status: 'ok', archive: badManifest }), undefined)
  const badItem = archiveRecord()
  badItem.items = [{ ...itemValue(), status: 'unknown' }]
  assert.equal(parseArchiveView({ status: 'ok', archive: badItem }), undefined)
  assert.equal(parseArchiveView({ status: 'error', archive: archiveRecord() }), undefined)
  assert.equal(
    parseArchiveList({ status: 'ok', archives: [{ ...archiveRecord(), workbench: 'other' }] }),
    undefined,
  )
  assert.equal(parseArchiveList({ status: 'ok', archives: [{ id: 'missing-fields' }] }), undefined)
  const badGrant = grantEnvelope()
  ;(badGrant.grant as Record<string, unknown>).method = 'POST'
  assert.equal(parseGrantView(badGrant), undefined)
  assert.equal(
    parseRetryResult({ status: 'ok', archive: archiveRecord(), retriedItemKeys: ['ok', 1] }),
    undefined,
  )
  assert.equal(
    grantExpired({ expiresAt: '2026-12-24T08:00:00.000Z' }, Date.parse('2026-12-24T08:00:00.000Z')),
    true,
  )
  assert.equal(
    grantExpired({ expiresAt: '2026-12-24T08:01:00.000Z' }, Date.parse('2026-12-24T08:00:00.000Z')),
    false,
  )
  assert.equal(grantExpired({ expiresAt: 'not-a-date' }), true)
})

const DELIVERY_WEB_SOURCES = [
  'lib/delivery-model.ts',
  'lib/delivery-client.ts',
  'lib/delivery-download.ts',
  'lib/delivery-archives-state.ts',
  'lib/delivery-parsers.ts',
  'lib/delivery-upload-state.ts',
  'app/workbench/DeliveryUploadForm.tsx',
  'app/workbench/DeliveryArchiveList.tsx',
  'app/workbench/DeliveryArchiveDetail.tsx',
  'app/workbench/DeliveryPanel.tsx',
]

test('网页交付源码不静态写本机目录，下载显式交由浏览器触发', async () => {
  const contents: string[] = []
  for (const path of DELIVERY_WEB_SOURCES) {
    contents.push(await readFile(resolve(root, 'apps/web', path), 'utf8'))
  }
  const combined = contents.join('\n')
  for (const forbidden of [
    'node:fs',
    "from 'fs'",
    'node:path',
    'writeFile',
    'createWriteStream',
    'showSaveFilePicker',
    'FileSystemWritableFileStream',
    'os.homedir',
    'process.env.HOME',
    'Desktop/',
    'outputDirectory',
  ]) {
    assert.equal(combined.includes(forbidden), false, `网页交付源码不得包含 ${forbidden}`)
  }
  assert.match(contents[2] ?? '', /document\.createElement\('a'\)/u)
  assert.match(contents[2] ?? '', /anchor\.click\(\)/u)
  assert.match(combined, /triggerBrowserDownload\(/u)
  const archiveView: DeliveryArchiveView | undefined = parseArchiveView({
    status: 'ok',
    archive: archiveRecord(),
  })
  assert.ok(archiveView)
})
