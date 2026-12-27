import { readBoundedStream, cancelBody } from './proxy-body.ts'
import { mediaLimit, mediaType } from './hypit-media.ts'
import { jsonError } from './identity-proxy.ts'

export async function mediaFileResponse(response: Response) {
  const type = response.headers.get('content-type')
  const length = response.headers.get('content-length')
  const invalid = () => jsonError(502, 'INVALID_MEDIA', '媒体响应无效，请重新查询。')
  if (response.status !== 200 || !mediaType(type) || Number(length) > mediaLimit) {
    await cancelBody(response)
    return invalid()
  }
  const data = await readBoundedStream(response.body, mediaLimit)
  if (!data.ok || !data.bytes.length || (length !== null && Number(length) !== data.bytes.length))
    return invalid()
  return new Response(new Uint8Array(data.bytes), {
    headers: {
      'Content-Type': type,
      'Content-Length': String(data.bytes.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
