import { expect, test } from '@playwright/test'
import { delivery } from '../lib/business-api/shared.ts'

const base = '/api/workbench/workspaces/w/workbenches/cy/projects/p/deliveries'
const issue = base + '/archive/items/item/download-grants'
const item = { id: 'item', versionId: 'v1', fileName: '成片 01.mp4' }
const nativeFetch = globalThis.fetch
const now = Date.now
const clicks: string[][] = []
let time = 0

function granted(id: string, archiveId = 'archive') {
  return Response.json({
    status: 'ok',
    grant: {
      grantId: id,
      archiveId,
      itemId: item.id,
      versionId: 'v1',
      url: '/files/' + id,
      method: 'GET',
      purpose: 'transfer',
      expiresAt: new Date(time + 1000).toISOString(),
      renewedFromGrantId: id === 'second' ? 'first' : null,
    },
  })
}

test.beforeEach(() => {
  time = now()
  Date.now = () => time
  clicks.length = 0
  Object.assign(globalThis, {
    document: {
      body: { append() {} },
      createElement: () => ({
        style: {},
        href: '',
        download: '',
        click() {
          clicks.push([this.href, this.download])
        },
        remove() {},
      }),
    },
  })
})

test.afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
  globalThis.fetch = nativeFetch
  Date.now = now
  Reflect.deleteProperty(globalThis, 'document')
})

test('SH-007 清单摘要匹配才按归档日期下载，失权取消在途下载', async () => {
  Object.assign(globalThis, { window: { setTimeout: (cleanup: () => void) => cleanup() } })
  const controller = new AbortController()
  const downloads = delivery.createDeliveryDownloads(base, controller.signal)
  const archive = { id: 'archive', archiveDate: '2026-12-30', manifestSha256: 'digest' }
  globalThis.fetch = async () => Response.json({ status: 'ok', manifest: {}, manifestSha256: 'digest' })
  await expect(downloads.downloadManifest({ ...archive, manifestSha256: 'wrong' })).resolves.toMatchObject({
    ok: false,
  })
  await expect(downloads.downloadManifest(archive)).resolves.toMatchObject({ ok: true })
  const pending = downloads.downloadManifest(archive)
  controller.abort()
  await expect(pending).resolves.toMatchObject({ ok: false })
  expect(clicks).toEqual([[expect.stringMatching(/^blob:/u), '2026-12-30-manifest.json']])
})

test('SH-007 连点只下载一次，后续复用授权，到期续签并保留原文件名', async () => {
  const requests: unknown[] = []
  globalThis.fetch = async (path, init) => {
    requests.push([path, init?.method, init?.credentials])
    return granted(path === issue ? 'first' : 'second')
  }
  const downloads = delivery.createDeliveryDownloads(base, new AbortController().signal)
  const download = () => downloads.downloadItem('archive', item)
  const first = download()
  await expect(download()).resolves.toMatchObject({ ok: false })
  await expect(first).resolves.toMatchObject({ ok: true, outcome: 'issued' })
  await expect(download()).resolves.toMatchObject({ ok: true, outcome: 'active' })
  time += 1000
  await expect(download()).resolves.toMatchObject({ ok: true, outcome: 'renewed' })
  expect(requests).toEqual([
    [issue, 'POST', 'same-origin'],
    [issue + '/first/renew', 'POST', 'same-origin'],
  ])
  expect(clicks).toEqual([
    ['/files/first', '成片 01.mp4'],
    ['/files/first', '成片 01.mp4'],
    ['/files/second', '成片 01.mp4'],
  ])
})

test('SH-007 失权阻断迟到的授权和缓存下载，新会话独立签发', async () => {
  let count = 0
  globalThis.fetch = async (path) => granted(String(++count), path === issue ? 'archive' : 'other')
  const controller = new AbortController()
  const downloads = delivery.createDeliveryDownloads(base, controller.signal)
  await downloads.downloadItem('archive', item)
  const pending = downloads.downloadItem('other', item)
  controller.abort()
  await expect(pending).resolves.toMatchObject({ ok: false })
  await expect(downloads.downloadItem('archive', item)).resolves.toMatchObject({ ok: false })
  const fresh = delivery.createDeliveryDownloads(base, new AbortController().signal)
  await expect(fresh.downloadItem('archive', item)).resolves.toMatchObject({ outcome: 'issued' })
  expect(clicks).toEqual([
    ['/files/1', item.fileName],
    ['/files/3', item.fileName],
  ])
})

test('SH-007 拒绝错档、已过期的授权，续签失败不回退到旧链接', async () => {
  const downloads = delivery.createDeliveryDownloads(base, new AbortController().signal)
  const download = () => downloads.downloadItem('archive', item)
  globalThis.fetch = async () => granted('wrong', 'other')
  await expect(download()).resolves.toMatchObject({ ok: false })
  globalThis.fetch = async () => {
    const response = granted('expired')
    time += 1000
    return response
  }
  await expect(download()).resolves.toMatchObject({ ok: false })
  globalThis.fetch = async () => granted('first')
  await download()
  time += 1000
  globalThis.fetch = async () => Response.json({ code: 'FORBIDDEN' }, { status: 403 })
  await expect(download()).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' })
  expect(clicks).toEqual([['/files/first', item.fileName]])
})
