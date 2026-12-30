import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  ControlledHttpsClient,
  ControlledNetworkError,
  isPublicNetworkAddress,
  type ControlledRawResponse,
  type ControlledRequest,
  type ControlledTransport,
} from '../src/cy-cc0/network.ts'
import { ControlledCyCc0Source } from '../src/cy-cc0/source.ts'
import { importFile } from '../src/cy-cc0/audio-import.ts'
import { openGameArtSearchUrl, parseSoundPage } from '../src/cy-cc0/protocol.ts'
import { CyCc0CacheStore } from '../src/cy-cc0/store.ts'
import { CyCc0CatalogSynchronizer } from '../src/cy-cc0/synchronizer.ts'
import {
  audioUrl,
  pageUrl,
  licenseLink,
  soundMarkup,
  wavType,
  audio,
  memoryRepository,
  searchHtml,
  strictFetch,
  sha,
} from './support/cy-cc0-sources.mts'

const publicAddress = [{ address: '93.184.216.34', family: 4 as const }]

function response(
  statusCode: number,
  body: string | Buffer = '',
  headers: Record<string, string> = {},
): ControlledRawResponse {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body)
  return {
    statusCode,
    headers,
    body: (async function* () {
      yield bytes
    })(),
    destroy() {},
  }
}

function client(
  request: (input: ControlledRequest) => Promise<ControlledRawResponse>,
  overrides: Partial<ConstructorParameters<typeof ControlledHttpsClient>[0]> = {},
) {
  const transport: ControlledTransport = { request }
  return new ControlledHttpsClient({
    allowedOrigins: ['https://opengameart.org'],
    dnsLookup: async () => publicAddress,
    transport,
    connectTimeoutMs: 100,
    totalTimeoutMs: 500,
    maxResponseBytes: 1024,
    maxConcurrency: 2,
    ...overrides,
  })
}

test('受控客户端只发 HTTPS GET 到登记来源，并固定经过校验的公网地址', async () => {
  const seen: ControlledRequest[] = []
  const network = client(async (input) => {
    seen.push(input)
    return response(200, 'ok', { 'content-type': 'text/plain' })
  })
  for (const url of [
    'http://opengameart.org/content/mouse',
    'https://user:pass@opengameart.org/content/mouse',
    'https://invalid.test/content/mouse',
    'https://opengameart.org:444/content/mouse',
    'https://opengameart.org/content/mouse#fragment',
  ]) {
    await assert.rejects(network.get(url), (error: unknown) => {
      assert.ok(error instanceof ControlledNetworkError)
      assert.equal(error.code, 'origin_not_allowed')
      return true
    })
  }
  assert.equal(seen.length, 0)

  const result = await network.get('https://opengameart.org/content/mouse?check=1')
  assert.equal(result.text, 'ok')
  assert.equal(seen.length, 1)
  assert.equal(seen[0]!.address, '93.184.216.34')
  assert.equal(seen[0]!.servername, 'opengameart.org')
  assert.equal(seen[0]!.path, '/content/mouse?check=1')
  assert.equal(seen[0]!.connectTimeoutMs, 100)
  assert.deepEqual(seen[0]!.headers, {
    Host: 'opengameart.org',
    'User-Agent': 'Optisensus-CY-CC0/1.0',
    Accept: 'text/html,audio/wav,audio/mpeg',
    'Accept-Encoding': 'identity',
  })
})

test('SSRF 地址检查拒绝私网、回环、链路本地和 IPv4 映射地址', () => {
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.1.1',
    '192.168.1.1',
    '224.0.0.1',
    '::',
    '::1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    'fec0::1',
    '64:ff9b::7f00:1',
    '2001::1',
    '2002:7f00:1::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:0:7f00:1',
  ]) {
    assert.equal(isPublicNetworkAddress(address), false, address)
  }
  assert.equal(isPublicNetworkAddress('93.184.216.34'), true)
  assert.equal(isPublicNetworkAddress('2606:2800:220:1:248:1893:25c8:1946'), true)

  const network = client(async () => response(200, 'never'), {
    dnsLookup: async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ],
  })
  return assert.rejects(network.get('https://opengameart.org/'), (error: unknown) => {
    assert.ok(error instanceof ControlledNetworkError)
    assert.equal(error.code, 'address_not_public')
    return true
  })
})

test('DNS 失败、空结果与响应长度不符均拒绝，不进入后续传输', async () => {
  for (const lookup of [
    async (): Promise<readonly { address: string; family: 4 }[]> => [],
    async (): Promise<readonly { address: string; family: 4 }[]> => {
      throw new Error('dns down')
    },
  ]) {
    const network = client(async () => response(200, 'never'), { dnsLookup: lookup })
    await assert.rejects(network.get('https://opengameart.org/dns'), (error: unknown) => {
      assert.ok(error instanceof ControlledNetworkError)
      assert.equal(error.code, 'dns_failed')
      return true
    })
  }
  await assert.rejects(
    client(async () => response(200, 'ok', { 'content-length': '3' })).get('https://opengameart.org/short'),
    (error: unknown) => error instanceof ControlledNetworkError && error.code === 'network_failed',
  )
  await assert.rejects(
    client(async () => response(200, 'ok', { 'content-length': 'invalid' })).get(
      'https://opengameart.org/length',
    ),
    (error: unknown) => error instanceof ControlledNetworkError && error.code === 'response_too_large',
  )
})

test('不跟随重定向，并拒绝 403、429、压缩编码、超限和超时响应', async () => {
  const redirects: ControlledRequest[] = []
  const network = client(async (input) => {
    redirects.push(input)
    return response(301, '', { location: 'https://invalid.test/' })
  })
  await assert.rejects(network.get('https://opengameart.org/redirect'), (error: unknown) => {
    assert.ok(error instanceof ControlledNetworkError)
    assert.equal(error.code, 'redirect_forbidden')
    return true
  })
  assert.equal(redirects.length, 1)

  for (const status of [403, 404, 429]) {
    const statusNetwork = client(async () => response(status))
    await assert.rejects(statusNetwork.get('https://opengameart.org/status'), (error: unknown) => {
      assert.ok(error instanceof ControlledNetworkError)
      assert.equal(error.code, 'http_status')
      assert.equal(error.status, status)
      return true
    })
  }
  await assert.rejects(
    client(async () => response(200, 'zip', { 'content-encoding': 'gzip' })).get(
      'https://opengameart.org/encoded',
    ),
    (error: unknown) => error instanceof ControlledNetworkError && error.code === 'encoding_forbidden',
  )
  await assert.rejects(
    client(async () => response(200, Buffer.alloc(1025))).get('https://opengameart.org/large'),
    (error: unknown) => error instanceof ControlledNetworkError && error.code === 'response_too_large',
  )

  const slow = client(
    async (input) => ({
      statusCode: 200,
      headers: {},
      destroy() {},
      body: (async function* () {
        yield Buffer.alloc(0)
        await new Promise<void>((resolve, reject) => {
          input.signal.addEventListener('abort', () => reject(input.signal.reason), { once: true })
        })
      })(),
    }),
    { connectTimeoutMs: 10, totalTimeoutMs: 20 },
  )
  await assert.rejects(slow.get('https://opengameart.org/slow'), (error: unknown) => {
    assert.ok(error instanceof ControlledNetworkError)
    assert.equal(error.code, 'total_timeout')
    return true
  })
})

test('生产来源适配器把受控客户端的 HTTP 状态交给同步器区分 404 与 429', async () => {
  const source = new ControlledCyCc0Source(
    client(async () => response(429, 'limited', { 'content-length': '7' })),
  )
  assert.deepEqual(await source.get('https://opengameart.org/content/mouse'), {
    status: 429,
    headers: {},
    bytes: Buffer.alloc(0),
  })
  const redirect = new ControlledCyCc0Source(
    client(async () => response(302, '', { location: 'https://invalid.test/' })),
  )
  await assert.rejects(redirect.get('https://opengameart.org/content/mouse'), (error: unknown) => {
    assert.ok(error instanceof ControlledNetworkError)
    assert.equal(error.code, 'redirect_forbidden')
    return true
  })
})

test('并发上限约束所有网络请求，排队请求不会提前进入传输层', async () => {
  let active = 0
  let peak = 0
  let started = 0
  const gates: (() => void)[] = []
  const network = client(
    async () => {
      active += 1
      started += 1
      peak = Math.max(peak, active)
      await new Promise<void>((resolve) => gates.push(resolve))
      active -= 1
      return response(200, 'ok')
    },
    { maxConcurrency: 2, totalTimeoutMs: 1000 },
  )
  const pending = [
    network.get('https://opengameart.org/a'),
    network.get('https://opengameart.org/b'),
    network.get('https://opengameart.org/c'),
  ]
  while (started < 2) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(active, 2)
  gates.shift()!()
  while (started < 3) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(peak, 2)
  while (gates.length) gates.shift()!()
  await Promise.all(pending)
  assert.equal(peak, 2)
})

test('多轮排队后释放名额，DNS 挂起也受总超时约束', async () => {
  const url = 'https://opengameart.org/'
  const network = client(async () => response(200), { maxConcurrency: 1 })
  await Promise.all([network.get(url), network.get(url)])
  await network.get(url)
  const stalled = client(async () => response(200), {
    dnsLookup: () => new Promise(() => {}),
    connectTimeoutMs: 10,
    totalTimeoutMs: 30,
  })
  await assert.rejects(stalled.get(url), { code: 'total_timeout' })
})

test('OpenGameArt 解析到 198.18.0.0/15 时，在建立 HTTPS 连接前拒绝', async () => {
  const sent: string[] = []
  for (const address of ['198.18.0.0', '198.18.2.125', '198.19.255.255']) {
    const source = new ControlledCyCc0Source(
      client(
        async (request) => {
          sent.push(request.url.href)
          return response(200, 'unexpected')
        },
        { dnsLookup: async () => [{ address, family: 4 }] },
      ),
    )
    await assert.rejects(source.get('https://opengameart.org/art-search-advanced?keys=mouse'), {
      code: 'address_not_public',
    })
  }
  assert.deepEqual(sent, [])
})

test('作品页提取提交者、标题、唯一 CC0 和附件长度，排除混合授权与归档', () => {
  const html = soundMarkup(wavType)
  const parse = (body: string) => parseSoundPage(pageUrl, body, ['mouse'])
  const page = parse(html)
  assert.equal(page?.title, 'QA Tap')
  assert.equal(page?.author, 'QA')
  assert.equal(page?.licenseUrl, 'https://creativecommons.org/publicdomain/zero/1.0/')
  assert.equal(page?.files[0]?.bytes, audio.length)
  for (const bad of [
    html.replace(licenseLink, licenseLink + licenseLink.replace('CC0', 'CC-BY 3.0')),
    html.replace('license-name', 'not-license-name'),
    html.replace('creativecommons.org', 'creativecommons.org.example'),
    html.replace('>QA<', '><'),
    html.replace('Sound Effect', 'Music'),
    html.replaceAll('.wav', '.zip'),
    html.replaceAll('.wav', '.7z'),
    html.replace('audio/x-wav', 'audio/mpeg'),
    html.replace('length=', 'length=-'),
    html.replace(wavType, wavType + ' data-size="2"'),
  ])
    assert.equal(parse(bad), null)
})

test('二进制附件须同时匹配页面声明类型、长度及签名，归档跳过且保持在线', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-mime-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let html = soundMarkup(wavType)
  let bytes = audio
  let mime = 'application/octet-stream'
  const document = (s: string) => ({ status: 200, headers: {}, bytes: Buffer.from(s) })
  const { fetcher, requested } = strictFetch({
    [openGameArtSearchUrl('mouse')]: () => document(searchHtml('mouse', ['qa-tap'])),
    [openGameArtSearchUrl('swish')]: () => document(searchHtml('swish', ['swish-pack'])),
    [openGameArtSearchUrl('interface')]: () => document(searchHtml('interface', [])),
    'https://opengameart.org/content/swish-pack': () =>
      document(soundMarkup(wavType).replace('mouse', 'swish').replaceAll('.wav', '.7z')),
    [pageUrl]: () => document(html),
    [audioUrl]: () => ({ status: 200, headers: { 'content-type': mime }, bytes }),
  })
  const repository = memoryRepository()
  const sync = new CyCc0CatalogSynchronizer({
    mode: 'live',
    cache: new CyCc0CacheStore(root),
    source: fetcher,
    repository,
    probeAudio: async () => ({ durationSeconds: 0.01 }),
  })
  const refresh = () => sync.sync({ force: true })
  for (const claim of [
    '',
    'data-size="' + audio.length + '"',
    'type="audio/x-wav; length=1"',
    'type="audio/mpeg; length=' + audio.length + '"',
  ]) {
    html = soundMarkup(claim)
    assert.equal((await refresh()).itemCount, 0)
  }
  html = soundMarkup(wavType)
  bytes = Buffer.alloc(audio.length)
  assert.equal((await refresh()).itemCount, 0)
  bytes = audio
  mime = 'audio/mpeg'
  assert.equal((await refresh()).itemCount, 0)
  assert.equal(repository.replacements, 0)
  mime = 'application/octet-stream'
  const ready = await refresh()
  assert.equal(ready.state, 'ready')
  assert.equal(ready.itemCount, 1)
  assert.equal(repository.entries[0]?.sha256, sha(audio))
  assert.equal(repository.entries[0]?.contentType, 'audio/wav')
  assert.equal(
    requested.some((url) => url.endsWith('.7z')),
    false,
  )
})

test('MP3 二进制声明必须匹配 MPEG Layer III 签名，损坏帧及伪造长度在解码前拒绝', async () => {
  const html = soundMarkup('type="audio/mpeg; length=4"').replaceAll('.wav', '.mp3')
  const page = parseSoundPage(pageUrl, html, ['mouse'])
  assert.ok(page)
  const input = { ...page, pageUrl, file: page.files[0]!, previous: [] }
  let decoded = 0
  const check = (bytes: Buffer, length = '4') =>
    importFile(
      {
        source: {
          async get() {
            return {
              status: 200,
              headers: { 'content-type': 'application/octet-stream', 'content-length': length },
              bytes,
            }
          },
        },
        probeAudio: async () => {
          decoded++
          return { durationSeconds: 0.01 }
        },
      },
      1024,
      input,
    )
  const frame = Buffer.from([255, 251, 144, 100])
  assert.equal((await check(frame, '5')).ok, false)
  assert.equal((await check(Buffer.from([255, 255, 255, 255]))).ok, false)
  assert.equal((await check(Buffer.from('RIFF'))).ok, false)
  assert.equal(decoded, 0)
  assert.equal((await check(frame)).ok, true)
  assert.equal(decoded, 1)
})
