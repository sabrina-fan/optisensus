import { studioSourceVideoUrl, type StudioAssetVersion } from './frame-studio-api.ts'
import { readBoundedStream } from './proxy-body.ts'

export const videoPrefixLimit = 512 * 1024
type Source = { base: string; version: StudioAssetVersion; deny: () => void }

export async function readVideoPrefix({ base, version: v, deny }: Source, signal: AbortSignal) {
  const length = Math.min(videoPrefixLimit, v.byteSize)
  const response = await fetch(studioSourceVideoUrl(base, v.versionId), {
    headers: { Range: 'bytes=0-' + (length - 1) },
    signal,
    cache: 'no-store',
    redirect: 'error',
    mode: 'same-origin',
    referrerPolicy: 'no-referrer',
  })
  if (
    response.status !== 206 ||
    response.headers.get('content-range') !== 'bytes 0-' + (length - 1) + '/' + v.byteSize ||
    response.headers.get('content-type') !== v.contentType
  ) {
    if (response.status === 401 || response.status === 403) deny()
    await response.body?.cancel()
    return
  }
  const result = await readBoundedStream(response.body, length)
  if (!result.ok || result.bytes.length !== length) return
  return new Blob([new Uint8Array(result.bytes)], { type: v.contentType })
}
