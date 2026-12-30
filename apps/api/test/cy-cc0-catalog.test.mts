import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  CY_CC0_SEARCH_WORDS,
  openGameArtSearchUrl,
  parseSoundPage,
  parseSearchResults,
} from '../src/cy-cc0/protocol.ts'
import { CyCc0CatalogSynchronizer } from '../src/cy-cc0/synchronizer.ts'
import { CyCc0CacheStore } from '../src/cy-cc0/store.ts'
import {
  audio,
  sha,
  searchHtml,
  pageHtml,
  strictFetch,
  memoryRepository,
  goodSource,
  mixedSource,
  removalSource,
} from './support/cy-cc0-sources.mts'
test('OpenGameArt 协议只接受固定词、Sound Effect、CC0、作者与安全音频附件', () => {
  assert.deepEqual([...CY_CC0_SEARCH_WORDS], ['mouse', 'swish', 'interface'])
  assert.equal(
    openGameArtSearchUrl('mouse'),
    'https://opengameart.org/art-search-advanced?keys=mouse&field_art_type_tid%5B%5D=13&field_art_licenses_tid%5B%5D=4',
  )
  assert.deepEqual(parseSearchResults('mouse', searchHtml('mouse', ['mouse-click', 'mouse-click'])), [
    'https://opengameart.org/content/mouse-click',
  ])
  assert.deepEqual(parseSearchResults('swish', searchHtml('mouse', ['swish'])), [])
  assert.deepEqual(
    parseSearchResults(
      'mouse',
      searchHtml('mouse', ['mouse-click']).replace(
        '<option value="4" selected="selected">CC0</option>',
        '<option value="4">CC0</option>',
      ),
    ),
    [],
  )
})
test('来源页验证授权、作者、类型和关键词', () => {
  const url = 'https://opengameart.org/content/mouse-click'
  const valid = parseSoundPage(url, pageHtml({ title: 'Mouse Click', author: 'Alice', slug: 'mouse' }), [
    'mouse',
  ])
  assert.equal(valid?.author, 'Alice')
  assert.equal(valid?.license, 'CC0-1.0')
  assert.equal(valid?.files[0]?.contentType, 'audio/wav')
  assert.equal(valid?.files[0]?.bytes, audio.length)
  assert.equal(valid?.files[0]?.sha256, sha(audio))
  assert.equal(
    parseSoundPage(
      url,
      pageHtml({
        title: 'Mouse Click',
        author: 'Alice',
        slug: 'mouse',
        license: 'https://creativecommons.org/licenses/by/4.0/',
      }),
      ['mouse'],
    ),
    null,
  )
  assert.equal(
    parseSoundPage(url, pageHtml({ title: 'Mouse Click', author: '', slug: 'mouse' }), ['mouse']),
    null,
  )
  assert.equal(
    parseSoundPage(url, pageHtml({ title: 'Mouse Click', author: 'Alice', slug: 'mouse', type: 'Music' }), [
      'mouse',
    ]),
    null,
  )
  assert.equal(
    parseSoundPage(url, pageHtml({ title: 'Unrelated', author: 'Alice', slug: 'mouse' }), ['mouse']),
    null,
  )
})

test('同步校验来源与文件，七天内命中缓存，重复刷新不创建新目录版本', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-cache-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let now = new Date('2026-12-30T00:00:00.000Z')
  const cache = new CyCc0CacheStore(root)
  const repo = memoryRepository()
  const { fetcher, requested } = goodSource()
  const synchronizer = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache,
    repository: repo,
    source: fetcher,
    probeAudio: async (bytes) => {
      if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF') throw new Error('decode failed')
      return { durationSeconds: 0.01 }
    },
    now: () => now,
    cacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  })

  const first = await synchronizer.sync({ force: true })
  assert.equal(first.state, 'ready')
  assert.equal(first.itemCount, 2)
  assert.equal(repo.version, 1)
  assert.ok(requested.every((url) => url.startsWith('https://opengameart.org/')))
  assert.ok(requested.includes(openGameArtSearchUrl('mouse')))
  const versions = repo.entries.map((entry) => entry.versionId)

  const calls = requested.length
  await synchronizer.sync({ force: false })
  assert.equal(requested.length, calls)
  await synchronizer.sync({ force: true })
  assert.ok(requested.length > calls)
  assert.equal(repo.version, 1)
  assert.deepEqual(
    repo.entries.map((entry) => entry.versionId),
    versions,
  )
  now = new Date('2027-01-06T00:00:01.000Z')
  await synchronizer.sync({ force: false })
  assert.ok(requested.length > calls * 2)
  assert.equal(repo.version, 1)
})

test('非 CC0、缺作者、伪造摘要、损坏音频和超限文件零入库，旧目录保持可回退', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-invalid-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let now = new Date('2026-12-30T00:00:00.000Z')
  const cache = new CyCc0CacheStore(root)
  const repo = memoryRepository()
  let fail = false
  const { fetcher, validUrl } = mixedSource(() => fail)
  const synchronizer = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache,
    repository: repo,
    source: fetcher,
    probeAudio: async (bytes) => {
      if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF') throw new Error('decode failed')
      if (bytes.length > 4 * 1024 * 1024) throw new Error('too large')
      return { durationSeconds: 0.01 }
    },
    now: () => now,
    cacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  })

  const initial = await synchronizer.sync({ force: true })
  assert.equal(initial.state, 'ready')
  assert.deepEqual(
    repo.entries.map((entry) => entry.pageUrl),
    [validUrl],
  )
  assert.ok(initial.rejectedCount >= 5, JSON.stringify(initial))
  const kept = repo.entries

  now = new Date('2027-01-08T00:00:00.000Z')
  fail = true
  const failed = await synchronizer.sync({ force: true })
  assert.equal(failed.state, 'offline')
  assert.equal(failed.itemCount, 1)
  assert.deepEqual(repo.entries, kept)
})

test('撤权或证据丢失时同一来源停止可见，已有目录项才允许回退保留', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-revoke-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cache = new CyCc0CacheStore(root)
  const repo = memoryRepository()
  const pageUrl = 'https://opengameart.org/content/mouse-click'
  const fileUrl = 'https://opengameart.org/sites/default/files/mouse.wav'
  let recency = '2026-12-30T00:00:00.000Z'
  const { fetcher } = strictFetch({
    [openGameArtSearchUrl('mouse')]: () => ({
      status: 200,
      headers: {},
      bytes: Buffer.from(searchHtml('mouse', ['mouse-click'])),
    }),
    [openGameArtSearchUrl('swish')]: () => ({
      status: 200,
      headers: {},
      bytes: Buffer.from(searchHtml('swish', [])),
    }),
    [openGameArtSearchUrl('interface')]: () => ({
      status: 200,
      headers: {},
      bytes: Buffer.from(searchHtml('interface', [])),
    }),
    [pageUrl]: () => ({
      status: 200,
      headers: {},
      bytes: Buffer.from(
        pageHtml({
          title: 'Mouse Click',
          author: 'Alice',
          slug: 'mouse',
          ...(recency === 'revoked' ? { license: 'https://creativecommons.org/licenses/by/4.0/' } : {}),
        }),
      ),
    }),
    [fileUrl]: () => ({ status: 200, headers: { 'content-type': 'audio/wav' }, bytes: audio }),
  })
  const synchronizer = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache,
    repository: repo,
    source: fetcher,
    probeAudio: async () => ({ durationSeconds: 0.01 }),
    now: () => new Date(recency === 'revoked' ? '2027-01-08T00:00:00.000Z' : recency),
    cacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  })
  await synchronizer.sync({ force: true })
  assert.equal(repo.entries.length, 1)
  recency = 'revoked'
  const revoked = await synchronizer.sync({ force: true })
  assert.equal(revoked.state, 'ready')
  assert.equal(revoked.itemCount, 0)
  assert.equal(repo.version, 0)
})

test('页面与附件 404 撤除，429 保留当前目录并标明离线', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-removal-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cache = new CyCc0CacheStore(root)
  const repo = memoryRepository()
  let pageState: 'ok' | '429' | '404' = 'ok'
  let fileState: 'ok' | '429' | '404' = 'ok'
  const { fetcher, swishPage } = removalSource(
    () => pageState,
    () => fileState,
  )
  const synchronizer = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache,
    repository: repo,
    source: fetcher,
    probeAudio: async () => ({ durationSeconds: 0.01 }),
    now: () => new Date('2026-12-30T00:00:00.000Z'),
  })

  const initial = await synchronizer.sync({ force: true })
  assert.equal(initial.state, 'ready')
  assert.equal(initial.itemCount, 2)
  assert.equal(repo.version, 1)

  fileState = '429'
  const fileLimited = await synchronizer.sync({ force: true })
  assert.equal(fileLimited.state, 'offline')
  assert.equal(fileLimited.itemCount, 2)
  assert.equal(repo.version, 1)

  fileState = 'ok'
  pageState = '429'
  const pageLimited = await synchronizer.sync({ force: true })
  assert.equal(pageLimited.state, 'offline')
  assert.equal(pageLimited.itemCount, 2)
  assert.equal(repo.version, 1)

  pageState = '404'
  const pageRemoved = await synchronizer.sync({ force: true })
  assert.equal(pageRemoved.state, 'ready')
  assert.equal(pageRemoved.itemCount, 1)
  assert.deepEqual(
    repo.entries.map((entry) => entry.pageUrl),
    [swishPage],
  )

  fileState = '404'
  const fileRemoved = await synchronizer.sync({ force: true })
  assert.equal(fileRemoved.state, 'ready')
  assert.equal(fileRemoved.itemCount, 0)
  assert.deepEqual(repo.entries, [])
})

test('查询 404、429 或 HTML 改版时保留已核验目录并离线回退', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-template-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cache = new CyCc0CacheStore(root)
  const repo = memoryRepository()
  const pageUrl = 'https://opengameart.org/content/mouse-click'
  const fileUrl = 'https://opengameart.org/sites/default/files/mouse.wav'
  let mode: 'ok' | '404' | '429' | 'changed' = 'ok'
  const htmlResponse = (body: string) => ({
    status: 200,
    headers: { 'content-type': 'text/html' },
    bytes: Buffer.from(body),
  })
  const { fetcher } = strictFetch({
    [openGameArtSearchUrl('mouse')]: () => {
      if (mode === '404') return { status: 404, headers: {}, bytes: Buffer.alloc(0) }
      if (mode === '429') return { status: 429, headers: {}, bytes: Buffer.alloc(0) }
      const html = searchHtml('mouse', ['mouse-click'])
      return htmlResponse(
        mode === 'changed'
          ? html.replace(
              '<option value="4" selected="selected">CC0</option>',
              '<option value="4">CC0</option>',
            )
          : html,
      )
    },
    [openGameArtSearchUrl('swish')]: () => htmlResponse(searchHtml('swish', [])),
    [openGameArtSearchUrl('interface')]: () => htmlResponse(searchHtml('interface', [])),
    [pageUrl]: () => htmlResponse(pageHtml({ title: 'Mouse Click', author: 'Alice', slug: 'mouse' })),
    [fileUrl]: () => ({ status: 200, headers: { 'content-type': 'audio/wav' }, bytes: audio }),
  })
  const synchronizer = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache,
    repository: repo,
    source: fetcher,
    probeAudio: async () => ({ durationSeconds: 0.01 }),
    now: () => new Date('2026-12-30T00:00:00.000Z'),
  })

  assert.equal((await synchronizer.sync({ force: true })).itemCount, 1)
  for (const next of ['404', '429', 'changed'] as const) {
    mode = next
    const status = await synchronizer.sync({ force: true })
    assert.equal(status.state, 'offline', next)
    assert.equal(status.itemCount, 1, next)
    assert.equal(repo.version, 1, next)
  }
  mode = 'ok'
  assert.equal((await synchronizer.sync({ force: true })).state, 'ready')
})

test('拒绝伪造域名、注释授权、混合授权和畸形摘要', () => {
  const page = pageHtml({ title: 'Mouse Click', author: 'Alice', slug: 'mouse' })
  for (const html of [
    page.replace('creativecommons.org', 'creativecommonsXorg'),
    page.replace('<a href="https://creativecommons', '<a data-href="https://creativecommons'),
    page.replace(/<a href="https:\/\/creativecommons[^>]+>CC0<\/a>/u, '<!--$&-->'),
    page.replace('CC0</a>', 'CC0</a> CC BY'),
    page.replace('data-sha256="', 'data-sha256="bad-'),
  ])
    assert.equal(parseSoundPage('https://opengameart.org/content/mouse', html, ['mouse']), null)
})

test('搜索筛选必须可见，拒绝注释和 data 属性伪装', () => {
  const html = searchHtml('mouse', ['mouse-click'])
  for (const sample of [
    '<!--' + html + '-->',
    html.replaceAll(' selected=', ' data-selected='),
    html.replace('name="keys"', 'data-name="keys"'),
  ]) {
    assert.deepEqual(parseSearchResults('mouse', sample), [])
  }
})

test('后台同步与显式刷新合并，进行中状态可读且限速不恢复同轮撤权项', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-refresh-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cache = new CyCc0CacheStore(root)
  const repository = memoryRepository()
  const { fetcher, requested } = goodSource()
  const entered = barrier()
  const release = barrier()
  let revoked = false
  const sync = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache,
    repository,
    probeAudio: async () => ({ durationSeconds: 0.01 }),
    source: {
      async get(url) {
        entered.resolve()
        await release.promise
        if (revoked && url === openGameArtSearchUrl('interface'))
          return { status: 429, headers: {}, bytes: Buffer.alloc(0) }
        if (revoked && url.includes('/content/')) return { status: 404, headers: {}, bytes: Buffer.alloc(0) }
        return fetcher.get(url)
      },
    },
  })
  const background = sync.sync()
  await entered.promise
  const refresh = sync.sync({ force: true })
  assert.equal((await sync.status()).state, 'syncing')
  release.resolve()
  const results = await Promise.all([background, refresh])
  assert.deepEqual(
    results.map((r) => r.itemCount),
    [2, 2],
  )
  assert.equal(repository.replacements, 1)
  assert.deepEqual(
    requested.filter((url) => url.includes('?')),
    CY_CC0_SEARCH_WORDS.map(openGameArtSearchUrl),
  )
  revoked = true
  const offline = await sync.sync({ force: true })
  assert.equal(offline.state, 'offline')
  assert.equal(offline.itemCount, 0)
  assert.deepEqual(repository.entries, [])
})

function barrier() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}
