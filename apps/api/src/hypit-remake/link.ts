import { lookup } from 'node:dns'
import { get } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { Readable } from 'node:stream'
import { fail } from '../hypit/errors.ts'
import { importAllowedLink, type FetchLike } from '../hypit/source.ts'

const reserved = new BlockList()
for (const [base, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  reserved.addSubnet(base, prefix)

const pinnedDownload: FetchLike = (url, init) =>
  new Promise((resolve, reject) => {
    const request = get(
      url,
      {
        agent: false,
        family: 4,
        signal: init.signal ?? undefined,
        lookup(host, _options, done) {
          lookup(host, { family: 4 }, (error, address) => {
            if (error || reserved.check(address)) return done(error ?? new Error('拒绝非公网地址'), '', 4)
            done(null, address, 4)
          })
        },
      },
      (response) => {
        const status = response.statusCode ?? 500
        const headers = new Headers()
        for (const name of ['content-length', 'content-type']) {
          const value = response.headers[name]
          if (typeof value === 'string') headers.set(name, value)
        }
        if (
          status !== 200 ||
          Number(headers.get('content-length')) > 100 * 1024 * 1024 ||
          !headers.get('content-type')?.startsWith('video/')
        ) {
          response.destroy()
          resolve(new Response(null, { status, headers }))
          return
        }
        resolve(new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, headers }))
      },
    )
    request.on('error', reject)
  })

export async function downloadLink(raw: string, origins: string[]) {
  const url = URL.parse(raw)
  if (
    !url ||
    url.protocol !== 'https:' ||
    [url.username, url.password, url.search, url.hash].some(Boolean) ||
    isIP(url.hostname) ||
    url.hostname.startsWith('[') ||
    !origins.includes(url.origin)
  ) {
    fail('SOURCE_UNAUTHORIZED', '参考片来源未授权')
  }
  const result = await importAllowedLink(url.href, {
    allowedLinkOrigins: origins,
    maxBytes: 100 * 1024 * 1024,
    timeoutMs: 30000,
    fetchImpl: pinnedDownload,
  })
  if (!result.ok) fail(result.diagnostic.code, result.diagnostic.message)
  return result.source
}
