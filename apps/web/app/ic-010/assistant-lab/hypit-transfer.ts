import { triggerBrowserDownload } from '../../../lib/delivery-download.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { verify } from './hypit-file.ts'
import { mp4, request, type Run } from './hypit-run.ts'

function transferUrl(input: unknown, version: string) {
  const grant = asRecord(input)
  if (grant?.purpose !== 'transfer' || grant.method !== 'GET' || grant.versionId !== version) throw Error()
  if (typeof grant.expiresAt !== 'string' || !(Date.parse(grant.expiresAt) > Date.now())) throw Error()
  if (typeof grant.url !== 'string') throw Error()
  return signedUrl(new URL(grant.url))
}
function signedUrl(url: URL) {
  // 受控构建仅在本机合成环境签发 MP-002 取回授权。
  if (url.hostname !== '127.0.0.1' || location.hostname !== '127.0.0.1') throw Error()
  if (!['http:', 'https:'].includes(url.protocol)) throw Error()
  if (url.username || url.password || url.hash || !url.searchParams.get('sig')) throw Error()
  if (!/^\/v1\/cos\/grants\/[\w.:-]+$/u.test(url.pathname)) throw Error()
  return url
}
export async function transfer(path: string, run: Run, abort: AbortSignal) {
  const file = run.output
  if (!file || run.state !== 'succeeded') throw Error()
  const data = await request(path + '/transfer', abort, {})
  if (!mp4(data.fileName) || data.fileName !== file.fileName) throw Error()
  const url = transferUrl(data.grant, file.versionId)
  const res = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.any([abort, AbortSignal.timeout(120000)]),
  })
  if (res.status !== 200 || res.headers.get('content-type')?.split(';')[0] !== 'video/mp4') {
    await res.body?.cancel()
    throw Error()
  }
  const bytes = await verify(res, file.bytes, file.sha256)
  abort.throwIfAborted()
  const href = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }))
  try {
    triggerBrowserDownload(href, data.fileName)
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
}
