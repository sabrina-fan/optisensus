import { triggerBrowserDownload } from '../../delivery-download.ts'
import { asRecord } from '../../identity-client.ts'
import { mediaId, positive } from '../../hypit-media.ts'
import { verify } from './hypit-file.ts'
import { mp4, request, type Run } from './hypit-run.ts'

function transferUrl(input: unknown, version: string) {
  const grant = asRecord(input)
  if (grant?.purpose !== 'transfer' || grant.method !== 'GET' || grant.versionId !== version) throw Error()
  if (typeof grant.expiresAt !== 'string' || typeof grant.url !== 'string') throw Error()
  const expires = Date.parse(grant.expiresAt)
  if (!(expires > Date.now())) throw Error()
  const url = new URL(grant.url)
  checkSignature(url)
  if (!trusted(url, grant.grantId, expires)) throw Error()
  return { url, expires }
}
function checkSignature(url: URL) {
  if (url.username || url.password || url.hash) throw Error()
  if (url.searchParams.size !== 1 || !url.searchParams.get('sig')?.trim()) throw Error()
}

function trusted(url: URL, id: unknown, expires: number) {
  if (location.hostname === '127.0.0.1' && url.hostname === '127.0.0.1') {
    return localGrant(url, id)
  }
  if (location.protocol !== 'https:' || url.protocol !== 'https:' || !mediaId(id)) return false
  if (url.origin !== location.origin && url.origin !== 'https://airesp.tongchongpet.cn') return false
  return (
    expires <= Date.now() + 300000 && url.pathname === '/platform-api/v1/cos/grants/' + encodeURIComponent(id)
  )
}
function localGrant(url: URL, id: unknown) {
  if (!['http:', 'https:'].includes(url.protocol)) return false
  // 旧版回环夹具只返回签名路径。
  if (id === undefined) return /^\/v1\/cos\/grants\/[\w.:-]+$/u.test(url.pathname)
  return mediaId(id) && url.pathname === '/v1/cos/grants/' + encodeURIComponent(id)
}

export async function transfer(path: string, run: Run, abort: AbortSignal) {
  const file = run.output
  if (!file || run.state !== 'succeeded' || !positive(file.bytes, 128 * 1024 ** 2) || file.bytes < 12)
    throw Error()
  const data = await request(path + '/transfer', abort, {})
  if (!mp4(data.fileName) || data.fileName !== file.fileName) throw Error()
  const { url, expires } = transferUrl(data.grant, file.versionId)
  const bytes = await fetchVideo(url, file, abort)
  if (expires <= Date.now()) throw Error()
  abort.throwIfAborted()
  const href = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }))
  try {
    triggerBrowserDownload(href, data.fileName)
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
}
async function fetchVideo(url: URL, file: NonNullable<Run['output']>, abort: AbortSignal) {
  const res = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.any([abort, AbortSignal.timeout(120000)]),
  })
  if (
    res.redirected ||
    res.status !== 200 ||
    res.headers.get('content-type')?.split(';')[0] !== 'video/mp4'
  ) {
    await res.body?.cancel()
    throw Error()
  }
  const bytes = await verify(res, file.bytes, file.sha256)
  if (new TextDecoder().decode(bytes.subarray(4, 8)) !== 'ftyp') throw Error()
  return bytes
}
